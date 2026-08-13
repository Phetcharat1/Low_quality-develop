const BASKET_KEY = 'dailyBasketState';

function todayKey() {
  const now = new Date();
  const localDate = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return localDate.toISOString().slice(0, 10);
}

// คัดเลือกรายการตามระดับสต๊อกและวันหมดอายุ โดยไม่เรียก API ภายนอก
export function computeSuggestedBasket(stockData) {
  try {
    const items = Array.isArray(stockData?.items) ? stockData.items : [];
    return items.reduce((basket, item) => {
      const quantity = Number(item.quantity) || 0;
      const threshold = Number(item.minThreshold) || 0;
      let reason = '';

      if (quantity <= 0) reason = 'หมดสต๊อก';
      else if (quantity <= threshold) reason = 'เหลือน้อยกว่าเกณฑ์';
      else if (quantity <= threshold * 1.15) reason = 'ใกล้ถึงเกณฑ์ขั้นต่ำ';
      else if (item.expiryDays != null && Number(item.expiryDays) <= 2 && quantity <= threshold * 1.5) reason = 'ของสดหมดอายุไว ควรซื้อเติม';
      if (!reason) return basket;

      basket.push({
        id: item.id,
        name: item.name,
        unit: item.unit || 'หน่วย',
        reason,
        suggestedQty: Math.max(1, Math.round((threshold * 2 - quantity) * 10) / 10),
        pricePerUnit: item.pricePerUnit ?? 0
      });
      return basket;
    }, []);
  } catch (error) {
    console.error('คำนวณตะกร้าอัจฉริยะไม่สำเร็จ:', error);
    return [];
  }
}

// ตะกร้าจะหมดอายุทุกวัน เพื่อให้ระบบจัดรายการใหม่เสมอ
export function loadBasketState() {
  try {
    const saved = JSON.parse(localStorage.getItem(BASKET_KEY));
    return saved?.date === todayKey() && Array.isArray(saved.items) ? saved : null;
  } catch (error) {
    return null;
  }
}

export function clearBasketState() {
  try {
    localStorage.removeItem(BASKET_KEY);
  } catch (error) {
    console.error('ล้างตะกร้าไม่สำเร็จ:', error);
  }
}

export function saveBasketState(items) {
  try {
    localStorage.setItem(BASKET_KEY, JSON.stringify({
      date: todayKey(),
      items: items.map((item) => ({ id: item.id, qty: Number(item.qty), checked: Boolean(item.checked) }))
    }));
    return true;
  } catch (error) {
    console.error('บันทึกตะกร้าไม่สำเร็จ:', error);
    return false;
  }
}

export function buildTodayBasket(stockData) {
  const suggestions = computeSuggestedBasket(stockData);
  const saved = loadBasketState();
  if (!saved) {
    const fresh = suggestions.map((item) => ({ ...item, qty: item.suggestedQty, checked: false }));
    saveBasketState(fresh);
    return fresh;
  }

  const suggestionMap = new Map(suggestions.map((item) => [String(item.id), item]));
  const savedIds = new Set(saved.items.map((item) => String(item.id)));
  const merged = saved.items.map((savedItem) => ({
    ...(suggestionMap.get(String(savedItem.id)) || {
      id: savedItem.id,
      name: savedItem.name || 'รายการที่เพิ่มเอง',
      unit: savedItem.unit || 'หน่วย',
      reason: savedItem.reason || 'เพิ่มเอง',
      pricePerUnit: 0,
      suggestedQty: savedItem.qty
    }),
    qty: Number(savedItem.qty) || 1,
    checked: Boolean(savedItem.checked)
  }));

  suggestions.forEach((suggestion) => {
    if (!savedIds.has(String(suggestion.id))) {
      merged.push({ ...suggestion, qty: suggestion.suggestedQty, checked: false });
    }
  });
  saveBasketState(merged);
  return merged;
}
