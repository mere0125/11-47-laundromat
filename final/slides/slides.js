const slides = Array.from(document.querySelectorAll('.slide'));
const controls = document.querySelector('#controls');
const previous = document.querySelector('#previous');
const next = document.querySelector('#next');
const jump = document.querySelector('#jump');
const progress = document.querySelector('#progress');
let current = 0;

function show(index) {
  current = index;
  slides.forEach((slide, position) => {
    const visible = position === current;
    slide.hidden = !visible;
    if (!visible) slide.querySelectorAll('video').forEach(video => video.pause());
  });
  jump.value = String(current + 1);
  previous.disabled = current === 0;
  next.disabled = current === slides.length - 1;
  progress.textContent = `${current + 1} / ${slides.length}`;
}

function followHash() {
  const target = document.getElementById(location.hash.slice(1));
  const slide = target?.closest('.slide');
  const index = slides.indexOf(slide);
  show(index < 0 ? 0 : index);
  if (index >= 0 && target !== slide) target.scrollIntoView();
  else window.scrollTo(0, 0);
}

function goTo(index) {
  if (index < 0 || index >= slides.length || index === current) return;
  location.hash = slides[index].id;
}

previous.addEventListener('click', () => goTo(current - 1));
next.addEventListener('click', () => goTo(current + 1));
jump.addEventListener('change', () => goTo(Number(jump.value) - 1));
window.addEventListener('hashchange', followHash);
document.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      event.target.closest('input, textarea, select, video, [contenteditable]')) return;
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    goTo(current + (event.key === 'ArrowLeft' ? -1 : 1));
  }
});
followHash();
controls.hidden = false;
