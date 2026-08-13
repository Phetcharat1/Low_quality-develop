import { buildTodayBasket, clearBasketState, saveBasketState } from './basketManager.js';
import { loadStock, updateStock } from './stockManager.js';
import { showStockAlert } from './stockAlert.js';

let currentBasket = [];
let currentStock = null;

function stepForUnit(unit) {
  return unit === 'กิโลกรัม' || unit === 'กิโล' || unit === 'กก.' ? 0.5 : 1;
}

function renderBasket(basketItems) {
  currentBasket = basketItems;
  currentBasket.forEach((item) => {
    if (currentStock?.items) {
      const stockItem = currentStock.items.find((stock) => String(stock.id) === String(item.id));
      if (stockItem) {
        item.reason = Number(stockItem.quantity) <= 0
          ? 'หมดสต๊อก'
          : Number(stockItem.quantity) <= Number(stockItem.minThreshold || 0)
            ? 'เหลือน้อยกว่าเกณฑ์'
            : item.reason;
      }
    }
  });
  const container = document.getElementById('smart-basket-container');
  if (!container) return;

  const checkedCount = currentBasket.filter((item) => item.checked).length;
  const percent = currentBasket.length ? Math.round((checkedCount / currentBasket.length) * 100) : 0;
  container.innerHTML = '';

  if (currentBasket.length === 0) {
    container.innerHTML = '<div style="padding:24px;border-radius:16px;background:#fff1e6;color:#9a3412;font-weight:600">วันนี้ไม่มีรายการที่ต้องซื้อ</div>';
    return;
  }

  const card = document.createElement('section');
  card.style.cssText = 'background:#fff;border:1px solid #f1d4bf;border-radius:16px;padding:24px;box-shadow:0 8px 24px rgba(99,45,18,.08);';
  card.innerHTML = `<div style="display:flex;justify-content:space-between;gap:12px;align-items:center;flex-wrap:wrap"><div><h2 style="font-size:20px;font-weight:700;margin:0">🛒 ตะกร้าอัจฉริยะ</h2><p style="margin:6px 0;color:#63544d;font-size:14px">ซื้อแล้ว ${checkedCount}/${currentBasket.length} รายการ</p></div><button id="reset-basket" type="button" style="border:0;border-radius:10px;padding:10px 14px;background:#fff1e6;color:#9a3412;font-weight:600">จัดตะกร้าใหม่</button></div><div style="height:8px;background:#f3f4f6;border-radius:99px;margin:16px 0 20px"><div style="height:100%;width:${percent}%;background:#ea580c;border-radius:99px"></div></div>`;

  const list = document.createElement('div');
  list.style.cssText = 'display:grid;gap:10px;';
  currentBasket.forEach((item, index) => {
    const row = document.createElement('div');
    row.style.cssText = `display:flex;align-items:center;gap:12px;padding:12px;border-radius:12px;background:#fffaf5;opacity:${item.checked ? '.55' : '1'};`;
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.textContent = item.checked ? '✓' : '';
    toggle.setAttribute('aria-label', item.checked ? 'ยกเลิกซื้อแล้ว' : 'ติ๊กว่าซื้อแล้ว');
    toggle.style.cssText = `width:28px;height:28px;min-height:28px;border-radius:50%;border:2px solid ${item.checked ? '#15803d' : '#ea580c'};background:${item.checked ? '#15803d' : '#fff'};color:#fff;font-weight:700;`;
    toggle.onclick = async () => {
      if (!item.checked) {
        const result = updateStock(currentStock, { action: 'add', itemName: item.name, quantity: item.qty, unit: item.unit, price: null });
        showStockAlert({ ...result, itemName: item.name, unit: item.unit });
        if (!result.success) return;
      }
      item.checked = !item.checked;
      saveBasketState(currentBasket);
      renderBasket(currentBasket);
    };

    const info = document.createElement('div');
    info.style.cssText = 'flex:1;min-width:0;';
    info.innerHTML = `<div style="font-weight:700;text-decoration:${item.checked ? 'line-through' : 'none'}">${item.name}</div><small style="display:block;color:${item.reason === 'หมดสต๊อก' ? '#b91c1c' : '#63544d'};font-weight:${item.reason === 'หมดสต๊อก' ? '700' : '400'}">${item.reason}</small>`;

    const controls = document.createElement('div');
    controls.style.cssText = 'display:flex;align-items:center;gap:6px;white-space:nowrap;';
    const step = stepForUnit(item.unit);
    ['−', '+'].forEach((symbol) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = symbol;
      button.style.cssText = 'width:32px;height:32px;min-height:32px;border:0;border-radius:8px;background:#fed7aa;font-size:20px;';
      button.onclick = () => {
        item.qty = Math.max(step, Math.round((Number(item.qty) + (symbol === '+' ? step : -step)) * 10) / 10);
        saveBasketState(currentBasket);
        renderBasket(currentBasket);
      };
      controls.appendChild(button);
    });
    const amount = document.createElement('span');
    amount.textContent = `${item.qty} ${item.unit}`;
    amount.style.cssText = 'min-width:72px;text-align:center;font-weight:600;';
    controls.insertBefore(amount, controls.firstChild);
    const minusButton = controls.children[1];
    const plusButton = controls.children[2];
    controls.insertBefore(minusButton, amount);
    controls.appendChild(plusButton);
    row.append(toggle, info, controls);
    list.appendChild(row);
  });
  card.appendChild(list);

  const form = document.createElement('form');
  form.style.cssText = 'display:flex;gap:8px;margin-top:18px;';
  form.innerHTML = '<input name="name" required placeholder="เพิ่มวัตถุดิบเอง" style="flex:1;border:1px solid #ddd;border-radius:10px;padding:10px"><button type="submit" style="border:0;border-radius:10px;background:#ea580c;color:#fff;padding:10px 18px;font-weight:600">เพิ่ม</button>';
  form.onsubmit = (event) => {
    event.preventDefault();
    const name = form.elements.name.value.trim();
    if (!name) return;
    currentBasket.push({ id: `custom-${Date.now()}`, name, unit: 'หน่วย', reason: 'เพิ่มเอง', suggestedQty: 1, pricePerUnit: 0, qty: 1, checked: false });
    saveBasketState(currentBasket);
    renderBasket(currentBasket);
  };
  card.appendChild(form);
  container.appendChild(card);
  document.getElementById('reset-basket').onclick = async () => {
    clearBasketState();
    currentStock = await loadStock();
    currentBasket = buildTodayBasket(currentStock);
    renderBasket(currentBasket);
  };
}

export async function initSmartBasket() {
  currentStock = await loadStock({ forceFresh: true });
  // ล้างเฉพาะ state ของตะกร้า ไม่ล้าง stockInventory ที่เพิ่งโหลด
  clearBasketState();
  const basket = buildTodayBasket(currentStock);
  renderBasket(basket);
}

window.renderBasket = renderBasket;
window.initSmartBasket = initSmartBasket;
