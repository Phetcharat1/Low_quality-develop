const { useState } = React;
const { createRoot } = ReactDOM;
const VoiceToInventory = window.VoiceToInventory;

function App() {
  const [inventory, setInventory] = useState([]);

  return (
    <VoiceToInventory
      onSave={(items) => setInventory((current) => [...items, ...current])}
    />
  );
}

createRoot(document.getElementById('root')).render(<App />);

// เชื่อมเมนูหลักให้สลับหน้า และโหลดตะกร้าเมื่อเปิดเมนู
function showView(viewName) {
  document.querySelectorAll('.view').forEach((view) => {
    view.classList.toggle('hidden', view.id !== viewName);
  });
  document.querySelectorAll('.nav-link').forEach((link) => {
    link.classList.toggle('active', link.dataset.view === viewName);
  });
  if (viewName === 'smart-basket') window.initSmartBasket?.();
}

window.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('[data-view]').forEach((button) => {
    button.addEventListener('click', () => showView(button.dataset.view));
  });
  window.initSmartBasket?.();
});
