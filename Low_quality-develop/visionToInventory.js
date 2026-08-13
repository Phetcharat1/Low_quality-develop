import { loadStock, updateStock } from './stockManager.js';

const DEFAULT_CONFIDENCE_THRESHOLD = 0.7;
const VISION_RESULT_EVENT = 'visionExtractReady';

/**
 * เปิดตัวเลือกไฟล์หรือกล้อง และคืนค่าภาพในรูปแบบ base64
 * @returns {Promise<string>} ข้อมูลภาพแบบ data URL
 */
export function captureImage() {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.capture = 'environment';
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) {
        reject(new Error('ไม่ได้เลือกรูปภาพ'));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('อ่านรูปภาพไม่สำเร็จ'));
      reader.readAsDataURL(file);
    }, { once: true });
    input.click();
  });
}

/**
 * ส่งภาพเข้า vision model เพื่อจำแนกและอ่านข้อความจากใบเสร็จหรือเมนู
 * @param {string} imageBase64 ภาพแบบ data URL หรือ base64
 * @returns {Promise<Object>} ผลลัพธ์ JSON ตาม schema ของระบบ
 */
export async function classifyAndExtract(imageBase64) {
  if (!imageBase64) throw new Error('ไม่พบข้อมูลภาพ');

  const response = await fetch('/api/vision-to-inventory', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      image: imageBase64,
      prompt: `จำแนกภาพเป็น receipt หรือ menu ก่อนตอบ ผลลัพธ์ต้องเป็น JSON ล้วนเท่านั้น ห้ามมี markdown หรือข้อความอื่น
Schema:
{
  "sourceType": "receipt" | "menu",
  "confidence": 0,
  "items": [
    {
      "name": "string",
      "quantity": 0,
      "unit": "string",
      "unitPrice": 0,
      "purchaseDate": "YYYY-MM-DD หรือ null",
      "confidence": { "name": 0, "quantity": 0, "price": 0 }
    }
  ],
  "menuItems": [
    {
      "name": "string",
      "price": 0,
      "description": "string หรือ null",
      "confidence": { "name": 0, "price": 0 }
    }
  ]
}
ถ้าเป็น receipt ให้ใช้ items และให้ menuItems เป็น [] ถ้าเป็น menu ให้ใช้ menuItems และให้ items เป็น []`
    })
  });

  if (!response.ok) throw new Error(`เรียก vision model ไม่สำเร็จ (${response.status})`);
  const payload = await response.json();
  const raw = payload.result || payload.content || payload;
  const extracted = typeof raw === 'string'
    ? JSON.parse(raw.replace(/```json|```/g, '').trim())
    : raw;

  if (!['receipt', 'menu'].includes(extracted.sourceType)) {
    throw new Error('vision model จำแนกประเภทภาพไม่ถูกต้อง');
  }
  return extracted;
}

/**
 * แปลงผลลัพธ์จาก vision model เป็นข้อมูลสต๊อกหรือข้อมูลเมนูแยก collection
 * @param {Object} extractedData ผลลัพธ์จาก classifyAndExtract
 * @param {'receipt'|'menu'} sourceType ประเภทภาพ
 * @param {number} confidenceThreshold ค่าความมั่นใจขั้นต่ำ
 * @returns {Object} ข้อมูลที่ map แล้วพร้อม flags สำหรับตรวจสอบ
 */
export function mapExtractedToInventorySchema(
  extractedData,
  sourceType = extractedData?.sourceType,
  confidenceThreshold = DEFAULT_CONFIDENCE_THRESHOLD
) {
  if (sourceType === 'menu') {
    return {
      sourceType: 'menu',
      menuItems: (extractedData.menuItems || []).map((item) => ({
        name: item.name || '',
        price: Number(item.price) || 0,
        description: item.description || null,
        needsReview: {
          name: Number(item.confidence?.name) < confidenceThreshold,
          price: Number(item.confidence?.price) < confidenceThreshold
        }
      }))
    };
  }

  return {
    sourceType: 'receipt',
    items: (extractedData.items || []).map((item) => ({
      name: item.name || '',
      category: item.category || 'อื่นๆ',
      quantity: Number(item.quantity) || 0,
      unit: item.unit || 'หน่วย',
      unitPrice: Number(item.unitPrice) || 0,
      receivedDate: item.purchaseDate || null,
      needsReview: {
        name: Number(item.confidence?.name) < confidenceThreshold,
        quantity: Number(item.confidence?.quantity) < confidenceThreshold,
        price: Number(item.confidence?.price) < confidenceThreshold
      }
    }))
  };
}

/**
 * สร้างข้อมูล preview โดยไม่บันทึกลงสต๊อก
 * @param {Object} mappedData ข้อมูลที่ผ่านการ map แล้ว
 * @returns {Object} โครงสร้างสำหรับ UI preview
 */
export function previewBeforeCommit(mappedData) {
  const needsReview = (mappedData.items || []).some((item) => Object.values(item.needsReview || {}).some(Boolean));
  return {
    ...mappedData,
    requiresConfirmation: true,
    needsReview,
    previewCreatedAt: new Date().toISOString()
  };
}

/**
 * บันทึกข้อมูลที่ผู้ใช้ยืนยันแล้วลงสต๊อกผ่าน stockManager
 * @param {Object} confirmedData ข้อมูล receipt ที่ผู้ใช้ตรวจสอบแล้ว
 * @returns {Promise<Object>} ผลการบันทึกแต่ละรายการ
 */
export async function commitToInventory(confirmedData) {
  if (!confirmedData || confirmedData.sourceType !== 'receipt') {
    throw new Error('บันทึกได้เฉพาะข้อมูลใบเสร็จที่ยืนยันแล้ว');
  }

  const stock = await loadStock();
  const results = confirmedData.items.map((item) => updateStock(stock, {
    action: 'add',
    itemName: item.name,
    quantity: item.quantity,
    unit: item.unit,
    price: item.unitPrice
  }));

  window.dispatchEvent(new CustomEvent(VISION_RESULT_EVENT, {
    detail: { sourceType: 'receipt', results, data: confirmedData }
  }));
  return { stock, results };
}

/**
 * เริ่ม workflow Snap & Go ตั้งแต่ถ่ายภาพจนถึง preview
 * @returns {Promise<Object>} ข้อมูล preview ที่ส่งให้ UI
 */
export async function snapAndGo() {
  const imageBase64 = await captureImage();
  const extracted = await classifyAndExtract(imageBase64);
  const mapped = mapExtractedToInventorySchema(extracted, extracted.sourceType);
  const preview = previewBeforeCommit(mapped);
  window.dispatchEvent(new CustomEvent(VISION_RESULT_EVENT, { detail: preview }));
  return preview;
}

window.VisionToInventory = {
  captureImage,
  classifyAndExtract,
  mapExtractedToInventorySchema,
  previewBeforeCommit,
  commitToInventory,
  snapAndGo
};
