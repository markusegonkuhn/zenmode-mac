(function () {
  const params = new URLSearchParams(window.location.search || '');
  const hour = Math.min(23, Math.max(0, parseInt(params.get('hour'), 10) || 0));
  const playSound = params.get('playSound') === '1';

  const line = document.getElementById('line');
  if (line) {
    line.textContent = 'Es ist ' + hour + ' Uhr';
  }

  function playGong() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      const t0 = ctx.currentTime;
      const master = ctx.createGain();
      master.gain.setValueAtTime(0.35, t0);
      master.connect(ctx.destination);

      function strike(freq, delay, dur, vol) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t0 + delay);
        g.gain.setValueAtTime(0, t0 + delay);
        g.gain.linearRampToValueAtTime(vol, t0 + delay + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + delay + dur);
        osc.connect(g);
        g.connect(master);
        osc.start(t0 + delay);
        osc.stop(t0 + delay + dur + 0.05);
      }

      strike(196, 0, 2.8, 0.55);
      strike(392, 0.08, 2.2, 0.22);
      strike(588, 0.12, 1.6, 0.12);
    } catch (_) {
      /* ignore */
    }
  }

  if (playSound) {
    playGong();
  }

  function dismiss() {
    if (window.zen && typeof window.zen.chimeDismiss === 'function') {
      window.zen.chimeDismiss();
    }
  }

  document.body.addEventListener('click', dismiss);
  document.body.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') dismiss();
  });
})();
