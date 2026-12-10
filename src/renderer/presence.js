const countdownEl = document.getElementById('countdown');
const confirmBtn = document.getElementById('confirmBtn');
const layer = document.getElementById('layer');

function confirmPresence() {
  if (window.zen && window.zen.confirmPresence) {
    window.zen.confirmPresence();
  }
}

if (confirmBtn) {
  confirmBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    confirmPresence();
  });
}

let canDismiss = false;
setTimeout(() => {
  canDismiss = true;
}, 400);

function tryConfirm() {
  if (canDismiss) confirmPresence();
}

document.body.addEventListener('click', tryConfirm);
document.body.addEventListener('keydown', tryConfirm);
document.body.addEventListener('mousemove', tryConfirm);

if (window.zen && window.zen.onPresenceCountdown) {
  window.zen.onPresenceCountdown(({ secondsLeft }) => {
    if (countdownEl) {
      countdownEl.textContent = String(Math.max(0, secondsLeft));
    }
  });
}
