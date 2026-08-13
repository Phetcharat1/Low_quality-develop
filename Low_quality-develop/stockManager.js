const STORAGE_KEY = 'stockInventory';

// ต้องเปิดผ่าน local server เช่น VSCode Live Server เพราะ fetch จะถูก CORS บล็อกเมื่อใช้ file://
export async function loadStock({ forceFresh = false } = {}) {
  try {
    // ใช้ไฟล์ JSON เป็นแหล่งข้อมูลตั้งต้นเมื่อขอโหลดใหม่ เพื่อให้รายการล่าสุดแสดงจริง
    if (!forceFresh) {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    }

    // index.html อยู่ใน Low_quality-develop จึงย้อนออกหนึ่งชั้นไปยัง data
    const response = await fetch(`../data/stock-inventory.json? t=${Date.now()}`.replace('? ', '?'));
    if (!response.ok) throw new Error(`โหลดไฟล์สต๊อกไม่สำเร็จ (${response.status})`);
    const stock = await response.json();
    saveStock(stock);
    return stock;
  } catch (error) {
    console.error('โหลดข้อมูลสต๊อกไม่สำเร็จ:', error);
    return { items: [], categories: [] };
  }
}

export function saveStock(stockData) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stockData));
    return true;
  } catch (error) {
    console.error('บันทึกข้อมูลสต๊อกไม่สำเร็จ:', error);
    return false;
  }
}

function normalize(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ');
}

// ค้นหาจากชื่อมาตรฐานก่อน แล้วจึงค้นจากชื่อที่พูดหรือคำอีสาน
export function findItem(stockData, name, spokenName) {
  const targetName = normalize(name);
  const targetSpoken = normalize(spokenName);
  const items = Array.isArray(stockData?.items) ? stockData.items : [];

  const exact = items.find((item) => normalize(item.name) === targetName && targetName);
  if (exact) return exact;

  return items.find((item) => {
    const spokenNames = Array.isArray(item.spokenNames) ? item.spokenNames : [];
    return spokenNames.some((spoken) => normalize(spoken) === targetSpoken && targetSpoken);
  }) || null;
}

function createItem({ itemName, spokenName, quantity, unit, price }) {
  return {
    id: `itm-${Date.now()}`,
    name: normalize(itemName),
    spokenNames: spokenName ? [normalize(spokenName)] : [],
    category: 'อื่นๆ',
    quantity,
    unit: unit || 'หน่วย',
    pricePerUnit: price ?? 0,
    lastPurchasePrice: price == null ? 0 : price * quantity,
    minThreshold: 0,
    expiryDays: null,
    lastUpdated: new Date().toISOString(),
    source: 'voice'
  };
}

// คำนวณการเพิ่ม ลด หรือตั้งยอดสต๊อก พร้อมบันทึกสถานะล่าสุดลง localStorage
export function updateStock(stockData, payload) {
  try {
    const {
      action = 'add',
      itemName,
      spokenName,
      quantity: rawQuantity,
      unit,
      price
    } = payload || {};
    const quantity = Number(rawQuantity);

    if (!stockData || !Array.isArray(stockData.items) || !itemName || !Number.isFinite(quantity) || quantity < 0) {
      return { success: false, message: 'อัปเดตสินค้าไม่สำเร็จค่ะ', reason: 'ข้อมูลสินค้าไม่ถูกต้อง' };
    }

    let item = findItem(stockData, itemName, spokenName);
    const before = item ? Number(item.quantity) || 0 : 0;

    if (action === 'reduce' && !item) {
      return { success: false, message: 'อัปเดตสินค้าไม่สำเร็จค่ะ', reason: 'ไม่พบสินค้านี้ในสต๊อก' };
    }
    if (action === 'reduce' && before < quantity) {
      return { success: false, message: 'อัปเดตสินค้าไม่สำเร็จค่ะ', reason: 'สต๊อกไม่พอ' };
    }

    if (!item) {
      item = createItem({ itemName, spokenName, quantity, unit, price });
      stockData.items.push(item);
    } else if (action === 'add') {
      item.quantity = before + quantity;
      item.lastPurchasePrice = price ?? item.lastPurchasePrice;
      if (unit) item.unit = unit;
    } else if (action === 'reduce') {
      item.quantity = before - quantity;
    } else if (action === 'set') {
      item.quantity = quantity;
      if (unit) item.unit = unit;
    } else {
      item.quantity = before + quantity;
    }

    item.lastUpdated = new Date().toISOString();
    item.source = 'voice';
    stockData.updatedAt = item.lastUpdated;

    const saved = saveStock(stockData);
    if (!saved) return { success: false, message: 'อัปเดตสินค้าไม่สำเร็จค่ะ', reason: 'บันทึกข้อมูลไม่สำเร็จ' };

    return {
      success: true,
      message: 'อัปเดตสินค้าแล้วค่ะ',
      item,
      before,
      after: item.quantity,
      costCalculated: action === 'add' ? (price ?? 0) : action === 'reduce' ? quantity * (item.pricePerUnit || 0) : 0
    };
  } catch (error) {
    console.error('อัปเดตสต๊อกไม่สำเร็จ:', error);
    return { success: false, message: 'อัปเดตสินค้าไม่สำเร็จค่ะ', reason: error.message || 'เกิดข้อผิดพลาด' };
  }
}

export function inferActionFromText(rawTranscript) {
  const text = normalize(rawTranscript);
  if (/ใช้ไป|ขายไป|ตัดออก|หมด/.test(text)) return 'reduce';
  if (/เหลือ|นับได้|มีอยู่/.test(text)) return 'set';
  if (/ซื้อ|เพิ่ม|ราคา|บาท/.test(text)) return 'add';
  return 'add';
}

export function speakResult(success) {
  try {
    if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) return;
    const utterance = new SpeechSynthesisUtterance(success ? 'อัปเดตสินค้าแล้วค่ะ' : 'อัปเดตสินค้าไม่สำเร็จค่ะ');
    utterance.lang = 'th-TH';
    const thaiVoice = window.speechSynthesis.getVoices().find((voice) => voice.lang?.toLowerCase().startsWith('th'));
    if (thaiVoice) utterance.voice = thaiVoice;
    window.speechSynthesis.speak(utterance);
  } catch (error) {
    console.warn('ไม่สามารถพูดแจ้งผลได้:', error);
  }
}
