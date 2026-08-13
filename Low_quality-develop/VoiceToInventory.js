const { useEffect, useRef, useState } = React;

let stockManager;
let stockAlert;

async function loadStockModule() {
  if (!stockManager) stockManager = await import('./stockManager.js');
  return stockManager;
}

async function loadStockAlertModule() {
  if (!stockAlert) stockAlert = await import('./stockAlert.js');
  return stockAlert;
}
const {
  Check,
  Loader2,
  Mic,
  MicOff,
  Pencil,
  Trash2,
  X
} = window.LucideReact;

const SYSTEM_PROMPT = `คุณเป็นผู้ช่วยจัดการสต๊อกร้านอาหาร
แปลงคำศัพท์อีสานเป็นชื่อวัตถุดิบไทยกลางมาตรฐาน เช่น หมากเขือ=มะเขือ, บักนัด=สับปะรด, หมากพริก=พริก, บักหุ่ง=มะละกอ
แยกวัตถุดิบหลายรายการจากประโยคเดียว
ตอบเป็น JSON เท่านั้น รูปแบบ {"items":[{"name","spoken_name","quantity","unit","price"}]}
ถ้าไม่บอกราคาให้ price เป็น null`;

const DEMO_SENTENCES = [
  'ซื้อพริกสด 2 กิโล 80 บาท',
  'หมากเขือเปาะ 3 กิโล 45 บาท',
  'บักนัด 5 ลูก ราคา 100 บาท',
  'ซื้อไข่ไก่ 2 แผง กับน้ำมัน 3 ลิตร'
];

async function parseText(text) {
  try {
    const response = await fetch('/api/parse-voice-inventory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, systemPrompt: SYSTEM_PROMPT })
    });

    if (!response.ok) throw new Error('API ใช้งานไม่ได้');
    const payload = await response.json();
    const raw = payload.items ? payload : payload.content || payload.result || payload;
    const parsed = typeof raw === 'string' ? JSON.parse(raw.replace(/```json|```/g, '').trim()) : raw;
    if (!parsed || !Array.isArray(parsed.items)) throw new Error('รูปแบบข้อมูลจาก AI ไม่ถูกต้อง');
    return parsed.items.map(normalizeParsedItem);
  } catch (error) {
    console.warn('ใช้ตัวแยกรายการในเครื่องแทน:', error.message);
    const parsed = parseTextLocally(text);
    if (!parsed.length) throw new Error('ไม่สามารถแยกรายการจากข้อความนี้ได้');
    return parsed;
  }
}

function normalizeParsedItem(item) {
  return {
    name: item.name || '',
    spoken_name: item.spoken_name || item.name || '',
    quantity: item.quantity ?? '',
    unit: item.unit || 'หน่วย',
    price: item.price ?? null
  };
}

function parseTextLocally(text) {
  const results = [];
  const lines = String(text || '')
    .replace(/\r/g, '')
    .split(/\n|\s+-\s+/)
    .map((line) => line.replace(/^\s*-\s*/, '').trim())
    .filter(Boolean);

  lines.forEach((line) => {
    const parts = line.split(/\s+กับ\s+/).map((part) => part.trim()).filter(Boolean);
    parts.forEach((part) => {
      const match = part.match(/^(?:ซื้อ|เพิ่ม|ใช้|ขาย|ตัด)?\s*(.+?)\s*(\d+(?:\.\d+)?)\s*(กิโลกรัม|กิโล|กก\.|ลิตร|ลูก|แผง|ฟอง|ถุง|ขวด|ชิ้น|หน่วย)?(?:\s*(?:ราคา)?\s*(\d+(?:\.\d+)?)\s*บาท)?\s*$/);
      if (!match) return;
      const name = match[1].replace(/^(ซื้อ|เพิ่ม|ใช้|ขาย|ตัด)\s+/, '').trim();
      if (!name) return;
      results.push(normalizeParsedItem({
        name,
        spoken_name: name,
        quantity: Number(match[2]),
        unit: match[3] || 'หน่วย',
        price: match[4] ? Number(match[4]) : null
      }));
    });
  });

  return results;
}

function VoiceToInventory({ onSave }) {
  const [isOpen, setIsOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [loading, setLoading] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [manualMode, setManualMode] = useState(false);
  const [items, setItems] = useState([]);
  const [parsedItems, setParsedItems] = useState([]);
  const [error, setError] = useState('');
  const [audioLevel, setAudioLevel] = useState(0);
  const recognitionRef = useRef(null);
  const streamRef = useRef(null);
  const audioContextRef = useRef(null);
  const analyserRef = useRef(null);
  const frameRef = useRef(null);
  const finalTextRef = useRef('');

  useEffect(() => {
    const open = () => {
      setError('');
      setTranscript('');
      setItems([]);
      setParsedItems([]);
      setManualMode(false);
      setIsOpen(true);
    };
    window.addEventListener('open-voice-inventory', open);
    document.getElementById('root')?.addEventListener('open-voice-inventory', open);
    return () => {
      stopMeter();
      recognitionRef.current?.stop();
      window.removeEventListener('open-voice-inventory', open);
      document.getElementById('root')?.removeEventListener('open-voice-inventory', open);
    };
  }, []);

  const stopMeter = () => {
    if (frameRef.current) cancelAnimationFrame(frameRef.current);
    streamRef.current?.getTracks().forEach((track) => track.stop());
    audioContextRef.current?.close();
    streamRef.current = null;
    audioContextRef.current = null;
    analyserRef.current = null;
    setAudioLevel(0);
  };

  // อ่านระดับเสียงเพื่อทำคลื่นเสียงแบบเรียลไทม์
  const startMeter = async () => {
    if (!navigator.mediaDevices?.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      const context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 64;
      context.createMediaStreamSource(stream).connect(analyser);
      const values = new Uint8Array(analyser.frequencyBinCount);
      streamRef.current = stream;
      audioContextRef.current = context;
      analyserRef.current = analyser;

      const measure = () => {
        analyser.getByteFrequencyData(values);
        const average = values.reduce((sum, value) => sum + value, 0) / values.length;
        setAudioLevel(Math.min(100, average));
        frameRef.current = requestAnimationFrame(measure);
      };
      measure();
    } catch {
      setManualMode(true);
      setError('ไม่สามารถใช้ไมโครโฟนได้ ลองพิมพ์แทนได้เลย');
    }
  };

  const processText = async (text) => {
    if (!text.trim()) {
      setError('กรุณาพูดหรือพิมพ์รายการวัตถุดิบก่อน');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const parsedItems = await parseText(text);
      setItems(parsedItems);
      setParsedItems(parsedItems);
    } catch (parseError) {
      setManualMode(true);
      setError(`${parseError.message || 'เกิดข้อผิดพลาด'} ลองพิมพ์แทนได้เลย`);
    } finally {
      setLoading(false);
    }
  };

  // เริ่มและหยุดการรู้จำเสียงภาษาไทย
  const toggleRecording = () => {
    if (loading) return;
    if (recording) {
      recognitionRef.current?.stop();
      stopMeter();
      setRecording(false);
      return;
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setManualMode(true);
      setError('เบราว์เซอร์ไม่รองรับเสียงพูด ลองพิมพ์แทนได้เลย');
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = 'th-TH';
    recognition.interimResults = true;
    recognition.continuous = true;
    finalTextRef.current = '';
    setTranscript('');
    setError('');

    recognition.onresult = (event) => {
      let interim = '';
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const text = event.results[index][0].transcript;
        if (event.results[index].isFinal) finalTextRef.current += `${text} `;
        else interim += text;
      }
      setTranscript(`${finalTextRef.current}${interim}`.trim());
    };
    recognition.onerror = () => {
      stopMeter();
      setRecording(false);
      setManualMode(true);
      setError('ไมโครโฟนมีปัญหา ลองพิมพ์แทนได้เลย');
    };
    recognition.onend = () => {
      stopMeter();
      setRecording(false);
      if (finalTextRef.current.trim()) processText(finalTextRef.current);
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
      setRecording(true);
      startMeter();
    } catch {
      setManualMode(true);
      setError('ไม่สามารถเริ่มไมโครโฟนได้ ลองพิมพ์แทนได้เลย');
    }
  };

  const updateItem = (index, field, value) => {
    setItems((current) => current.map((item, itemIndex) => (
      itemIndex === index ? { ...item, [field]: value } : item
    )));
  };

  // ยืนยันบันทึกรายการพร้อม timestamp
  const saveItems = async () => {
    const sourceItems = items.length ? items : parsedItems;
    const validItems = sourceItems.filter((item) => item.name && item.quantity !== '');
    if (!validItems.length) {
      setError('กรุณาตรวจสอบรายการก่อนบันทึก');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const { loadStock, updateStock, inferActionFromText, speakResult } = await loadStockModule();
      const { showStockAlert } = await loadStockAlertModule();
      const stockData = await loadStock();
      const action = inferActionFromText(transcript);
      const allResults = validItems.map((item) => {
        const result = updateStock(stockData, {
          action,
          itemName: item.name,
          spokenName: item.spoken_name,
          quantity: item.quantity,
          unit: item.unit,
          price: item.price
        });
        showStockAlert({ ...result, itemName: item.name, unit: item.unit });
        return result;
      });

      const allSucceeded = allResults.length > 0 && allResults.every((result) => result.success);
      speakResult(allSucceeded);
      if (!allSucceeded) {
        setError('บางรายการอัปเดตไม่สำเร็จ กรุณาตรวจสอบข้อความแจ้งเตือน');
        return;
      }
      onSave?.(validItems.map((item) => ({ ...item, timestamp: new Date().toISOString() })));
      setItems([]);
      setParsedItems([]);
      setTranscript('');
      setIsOpen(false);
    } catch (error) {
      setError(error.message || 'อัปเดตสต๊อกไม่สำเร็จ');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      {isOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black p-4 text-white">
          <div className="w-full max-w-2xl">
            <div className="flex justify-end">
              <button type="button" onClick={() => { stopMeter(); setIsOpen(false); }} className="rounded-full p-2 text-white/70 hover:bg-white/10" aria-label="ปิด"><X /></button>
            </div>

            {items.length === 0 && !manualMode && (
              <div className="flex min-h-[65vh] flex-col items-center justify-center text-center">
                <div className="relative grid h-44 w-44 place-items-center">
                  <div className="absolute inset-0 rounded-full bg-orange-500/20 transition-transform duration-75" style={{ transform: `scale(${1 + audioLevel / 160})` }} />
                  <div className="absolute inset-5 rounded-full border border-orange-400/50 transition-transform duration-75" style={{ transform: `scale(${1 + audioLevel / 220})` }} />
                  <button type="button" disabled={loading} onClick={toggleRecording} className={`relative grid h-24 w-24 place-items-center rounded-full shadow-2xl ${recording ? 'bg-red-600' : 'bg-orange-600'} disabled:opacity-50`} aria-label="ไมโครโฟน">
                    {loading ? <Loader2 className="animate-spin" size={34} /> : recording ? <MicOff size={34} /> : <Mic size={34} />}
                  </button>
                </div>
                <h2 className="mt-8 text-2xl font-bold">{loading ? 'AI กำลังประมวลผล...' : recording ? 'กำลังฟังอยู่' : 'แตะเพื่อพูดรายการวัตถุดิบได้เลย'}</h2>
                <p className="mt-2 text-white/60">{recording ? 'แตะไมค์เพื่อหยุดบันทึก' : 'เช่น ซื้อพริกสด 2 กิโล 80 บาท'}</p>
                <div className="mt-8 flex h-12 items-center justify-center gap-1">
                  {Array.from({ length: 28 }, (_, index) => <span key={index} className="w-1 rounded-full bg-orange-400 transition-all duration-75" style={{ height: `${recording ? 8 + Math.max(2, audioLevel) * (0.3 + (index % 5) / 8) : 8}px`, opacity: recording ? 1 : 0.35 }} />)}
                </div>
                <div className="mt-8 min-h-16 max-w-xl rounded-2xl bg-white/10 px-5 py-4 text-lg text-white/90">{transcript || 'ประโยคที่พูดจะแสดงตรงนี้'}</div>
                <button type="button" onClick={() => setManualMode(true)} className="mt-6 flex items-center gap-2 text-sm text-white/70 hover:text-white"><Pencil size={16} /> พิมพ์แทนการพูด</button>
              </div>
            )}

            {manualMode && items.length === 0 && (
              <div className="max-h-[78vh] overflow-y-auto rounded-3xl bg-[#fffaf5] p-5 text-[#2f241f] shadow-2xl sm:p-7">
                <div className="flex items-center justify-between">
                  <div><h2 className="text-2xl font-bold">Voice-to-Inventory</h2><p className="mt-1 text-sm text-black/55">ตรวจสอบรายการก่อนบันทึกเข้าสต๊อก</p></div>
                  <button type="button" onClick={() => { stopMeter(); setIsOpen(false); }} aria-label="ปิด"><X /></button>
                </div>
                <div className="mt-6 rounded-2xl bg-white p-5 shadow-sm">
                  <textarea value={transcript} onChange={(event) => { setTranscript(event.target.value); setItems([]); setError(''); }} className="min-h-24 w-full rounded-xl border p-3" placeholder="เช่น ซื้อหมูสับ 3 กิโล 240 บาท" />
                  <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                    <button type="button" onClick={() => { setTranscript(''); setItems([]); setParsedItems([]); setError(''); setManualMode(false); }} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', backgroundColor: '#ea580c', color: '#ffffff', border: '0', borderRadius: '12px', padding: '12px 16px', fontSize: '14px', fontWeight: '600' }}>
                      🎙 ลองพูดใหม่
                    </button>
                    <button type="button" disabled={loading} onClick={() => processText(transcript)} style={{ display: 'inline-block', visibility: 'visible', opacity: 1, backgroundColor: '#ea580c', color: '#ffffff', border: 'none', borderRadius: '12px', padding: '12px 16px', fontSize: '14px', fontWeight: '600' }}>แยกรายการ</button>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">{DEMO_SENTENCES.map((sentence) => <button type="button" key={sentence} onClick={() => setTranscript(sentence)} className="rounded-full bg-black/5 px-3 py-2 text-xs hover:bg-orange-100">{sentence}</button>)}</div>
                </div>
                {error && <div className="mt-4 rounded-xl bg-red-50 p-4 text-sm text-red-700">{error}</div>}
              </div>
            )}

            {items.length > 0 && (
              <div className="mt-4 max-h-[78vh] overflow-y-auto rounded-3xl bg-[#fffaf5] p-5 text-[#2f241f] shadow-2xl sm:p-7">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="text-2xl font-bold">Voice-to-Inventory</h2>
                    <p className="mt-1 text-sm text-black/55">ตรวจสอบรายการก่อนบันทึกเข้าสต๊อก</p>
                  </div>
                </div>
                <button type="button" onClick={() => { setItems([]); setParsedItems([]); setError(''); setManualMode(true); }} style={{ display: 'block', visibility: 'visible', opacity: 1, backgroundColor: '#ea580c', color: '#ffffff', border: '0', borderRadius: '12px', padding: '12px 16px', marginTop: '16px', fontSize: '14px', fontWeight: '600', boxShadow: '0 4px 10px rgba(0, 0, 0, 0.15)' }}>
                  กลับไปแก้ไขข้อมูล
                </button>
                <h3 className="mt-5 text-lg font-bold">ยืนยันก่อนบันทึก</h3>
                <div className="mt-3 space-y-3">{items.map((item, index) => <div key={`${item.spoken_name}-${index}`} className="rounded-2xl bg-white p-4 shadow-sm"><div className="grid gap-2 sm:grid-cols-2">{['name', 'spoken_name', 'quantity', 'unit', 'price'].map((field) => <label key={field} className="text-xs font-semibold text-black/55">{field === 'name' ? 'ชื่อมาตรฐาน' : field === 'spoken_name' ? 'ชื่อที่พูด' : field === 'quantity' ? 'จำนวน' : field === 'unit' ? 'หน่วย' : 'ราคา'}<input type={field === 'quantity' || field === 'price' ? 'number' : 'text'} value={item[field] ?? ''} onChange={(event) => updateItem(index, field, event.target.value)} className="mt-1 w-full rounded-lg border p-2 text-sm" /></label>)}</div></div>)}</div>
                <button type="button" onClick={() => { setItems([]); setParsedItems([]); setError(''); setManualMode(true); }} className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 py-3 font-semibold text-white"><Check size={18} /> ตกลง</button>
                <button type="button" onClick={saveItems} style={{ display: 'flex', visibility: 'visible', opacity: 1, width: '100%', alignItems: 'center', justifyContent: 'center', gap: '8px', marginTop: '12px', border: '0', borderRadius: '12px', backgroundColor: '#15803d', padding: '12px 16px', color: '#ffffff', fontSize: '16px', fontWeight: '600', boxShadow: '0 4px 10px rgba(0, 0, 0, 0.15)' }}><Check size={18} /> บันทึกและอัปเดต</button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

window.VoiceToInventory = VoiceToInventory;
