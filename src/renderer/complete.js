const taskLabel = document.getElementById('taskLabel');
const yesBtn = document.getElementById('yesBtn');
const noBtn = document.getElementById('noBtn');

(async () => {
  const state = await window.zen.getState();
  taskLabel.textContent = state.title ? `"${state.title}"` : '';
})();

yesBtn.addEventListener('click', async () => {
  await window.zen.completeTask();
});

noBtn.addEventListener('click', async () => {
  await window.zen.cancelComplete();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    e.preventDefault();
    void window.zen.cancelComplete();
  }
});
