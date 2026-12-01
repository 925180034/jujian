// Only the standalone reference page loads this adapter.
(() => {
  const prefix = 'jujian.modern-archive.space.402.v1.';
  function read(scheme) {
    try { return JSON.parse(localStorage.getItem(prefix + scheme)); }
    catch { return null; }
  }
  function layouts() { return { reading: read('reading'), flow: read('flow') }; }
  let lastRoomLayout;
  try { lastRoomLayout = localStorage.getItem(prefix + 'last'); } catch {}
  window.roomLayoutStorage = {
    roomLayouts: layouts(), lastRoomLayout, read,
    save(scheme, record) {
      localStorage.setItem(prefix + scheme, JSON.stringify(record));
      try { localStorage.setItem(prefix + 'last', scheme); } catch {}
      if (window.parent !== window) {
        const name = scheme === 'reading' ? '阅读窗边' : '通畅动线';
        window.parent.postMessage({ type: 'jujian:space-saved', name }, '*');
      }
    },
  };
  window.addEventListener('storage', event => {
    if (event.key === null || event.key.startsWith(prefix)) window.refreshRoomLayouts?.(layouts());
  });
})();
