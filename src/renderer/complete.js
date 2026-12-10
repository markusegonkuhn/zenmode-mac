const taskLabel = document.getElementById('taskLabel');
const taskHint = document.getElementById('taskHint');
const yesBtn = document.getElementById('yesBtn');
const zenOnlyBtn = document.getElementById('zenOnlyBtn');
const noBtn = document.getElementById('noBtn');

/** Mit verknüpfter Aufgabe: „Ja“ hakt sie auch im Aufgabensystem ab, „Nur Zen beenden“ lässt sie offen. */
let linkedTaskRef = null;

(async () => {
  const state = await window.zen.getState();
  taskLabel.textContent = state.title ? `„${state.title}“` : '';
  linkedTaskRef = state.taskRef || null;
  if (linkedTaskRef) {
    yesBtn.textContent = 'Erledigt, auch im Ticket';
    zenOnlyBtn.hidden = false;
    taskHint.hidden = false;
    taskHint.textContent = `„Erledigt“ hakt ${linkedTaskRef} ab. „Nur Zen beenden“ meldet nur die Zeit, die Aufgabe bleibt offen.`;
  }
})();

yesBtn.addEventListener('click', async () => {
  await window.zen.completeTask({ markTaskDone: Boolean(linkedTaskRef) });
});

zenOnlyBtn.addEventListener('click', async () => {
  await window.zen.completeTask({ markTaskDone: false });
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
