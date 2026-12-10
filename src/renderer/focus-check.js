const taskLabel = document.getElementById('taskLabel');
const elapsedLabel = document.getElementById('elapsedLabel');
const stayBtn = document.getElementById('stayBtn');
const switchBtn = document.getElementById('switchBtn');

(async () => {
  const state = await window.zen.getState();
  taskLabel.textContent = state.title ? `„${state.title}“` : '';
  const minutes = Math.floor((state.elapsed || 0) / 60);
  elapsedLabel.textContent = `Seit ${minutes} Min dabei. „Was anderes“ schließt sie ab, dann trägst du die neue ein.`;
})();

stayBtn.addEventListener('click', () => window.zen.focusCheckStay());
switchBtn.addEventListener('click', () => window.zen.focusCheckSwitch());

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    window.zen.focusCheckStay();
  }
});
