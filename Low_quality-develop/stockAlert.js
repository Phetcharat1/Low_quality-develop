const OVERSTOCK_DAYS = 7;

export function showStockAlert(result) {
  const container = document.getElementById('stock-alert-container');
  if (!container) return;

  const alert = document.createElement('div');
  const success = Boolean(result?.success);
  const itemName = result?.itemName || result?.item?.name || 'สินค้า';
  const unit = result?.unit || result?.item?.unit || 'หน่วย';
  const detail = success
    ? `${itemName}: ${result.before} → ${result.after} ${unit}${result.costCalculated ? ` (ซื้อเพิ่ม ${result.costCalculated} บาท)` : ''}`
    : `${itemName}: อัปเดตไม่สำเร็จ (${result.reason || 'เกิดข้อผิดพลาด'})`;

  Object.assign(alert.style, {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '10px',
    minWidth: '280px',
    maxWidth: '380px',
    marginBottom: '10px',
    padding: '14px 16px',
    borderRadius: '12px',
    boxShadow: '0 8px 24px rgba(0,0,0,.16)',
    color: '#222',
    background: success ? '#dcfce7' : '#fee2e2',
    border: `1px solid ${success ? '#86efac' : '#fca5a5'}`,
    fontSize: '14px',
    lineHeight: '1.5'
  });

  const icon = document.createElement('strong');
  icon.textContent = success ? '✓' : '✕';
  icon.style.color = success ? '#15803d' : '#b91c1c';

  const message = document.createElement('span');
  message.textContent = detail;
  alert.append(icon, message);
  container.appendChild(alert);

  const timeout = setTimeout(() => alert.remove(), 5000);
  alert.addEventListener('click', () => {
    clearTimeout(timeout);
    alert.remove();
  });
}

function isOverstocked(item) {
  const quantity = Number(item.quantity);
  const threshold = Number(item.minThreshold);
  const expiryDays = Number(item.expiryDays);
  return quantity > 0
    && Number.isFinite(expiryDays)
    && expiryDays <= OVERSTOCK_DAYS
    && (quantity >= Math.max(threshold, 1) || expiryDays <= 2);
}

export function showOverstockAlerts(stockData) {
  const container = document.getElementById('stock-alert-container');
  if (!container || !Array.isArray(stockData?.items)) return;

  container.querySelectorAll('[data-overstock-alert="true"]').forEach((alert) => alert.remove());

  stockData.items.filter(isOverstocked).forEach((item) => {
    const alert = document.createElement('div');
    alert.dataset.overstockAlert = 'true';
    alert.style.cssText = 'display:flex;align-items:flex-start;gap:10px;min-width:280px;max-width:380px;margin-bottom:10px;padding:14px 16px;border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.16);color:#7f1d1d;background:#fee2e2;border:2px solid #dc2626;border-left:8px solid #b91c1c;font-size:14px;line-height:1.5;';
    alert.innerHTML = `<strong style="font-size:20px;color:#b91c1c">!</strong><span><b>ควรรีบระบายสต๊อก</b><br>${item.name} เหลือ ${item.quantity} ${item.unit} และใกล้หมดอายุใน ${item.expiryDays} วัน</span>`;
    container.appendChild(alert);
  });
}
