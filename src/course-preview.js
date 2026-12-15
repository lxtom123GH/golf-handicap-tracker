import { loadCourseOverlay, mountHoleOverlay } from './hole-overlay.js';
import './course-preview.css';

// Men’s Blue card checked 15 Dec 2026: https://golf.com.au/venue/gungahlin-lakes-golf-club
// These are *not* the distances from the provisional OSM tee locations.
export const BLUE_METRES = [360,304,190,326,165,493,417,503,314,322,192,385,454,276,355,511,135,417];

// A local practice surface, not a new scoring course. Deliberately absent
// from courseSlugFor: that path would enable assisted GPS and green targets.
export function bindCoursePreview() {
    const el = name => document.getElementById('preview-' + name);
    const dialog = document.getElementById('course-preview');
    if (!dialog?.showModal || !window.ResizeObserver) return;
    const canvas = el('map'), select = el('hole');
    const pressed = (name, value) => el(name).setAttribute('aria-pressed', String(value));
    const lines = new Map();
    let page, data, relief, attempt = 0, current = 1, outline = true, terrain = false;

    function drawLayers() {
        pressed('course', !terrain);
        pressed('terrain', terrain);
        pressed('fairway', outline);
        page.setTourLayers({ outline, relief: terrain ? relief : null, terrain: data.terrain });
    }
    function mode(which) {
        for (const name of ['pan', 'plan', 'actual']) pressed(name, which === name);
        page.setReadOnly(which === 'pan');
        page.setMode(which === 'actual' ? 'actual' : 'intended');
        el('hint').textContent = which === 'pan'
            ? 'Drag to pan. Pinch to zoom. Hold to measure.'
            : 'Swipe a ' + (which === 'plan' ? 'blue plan' : 'second line in orange') + ' from the tee. Nothing is saved.';
    }
    function report(curves) {
        canvas.dataset.plan = String(!!curves.intended);
        canvas.dataset.actual = String(!!curves.actual);
    }
    function show(number) {
        page?.destroy();
        current = number;
        select.value = String(number);
        const hole = data.holes[number];
        el('card').textContent = `Hole ${number} · Par ${hole.par} · Blue card ${BLUE_METRES[number - 1]} m`;
        el('note').textContent = number === 17 ? 'Blue tee position unconfirmed. Map ≈154 m. Practice only.'
            : number === 16 ? 'Pond crossing approximate. Not a penalty boundary. Practice only.'
            : 'Practice only. Mapped tees may differ from Blue. No GPS or scoring.';
        delete canvas.dataset.measure;
        const curves = lines.get(number) || {};
        report(curves);
        page = mountHoleOverlay(canvas, hole, {
            readOnly: true, fill: true, startXY: [0, 0], curves,
            onChange: ({ curves }) => { lines.set(number, curves); report(curves); },
        });
        drawLayers();
        mode('pan');
    }
    const resize = new ResizeObserver(() => { if (dialog.open) page?.resize(); });
    async function load() {
        const token = ++attempt;
        el('message').textContent = 'Loading course…';
        el('retry').classList.add('hidden');
        const loaded = await loadCourseOverlay('gungahlin');
        if (!dialog.open || token !== attempt) return;
        data = loaded;
        if (!data || !BLUE_METRES.every((_, i) => data.holes?.[i+1]?.green?.centre && data.holes[i+1].tee)) {
            el('message').textContent = 'Map unavailable. Reconnect and try again. ';
            el('retry').classList.remove('hidden');
            return;
        }
        el('loading').classList.add('hidden');
        el('body').classList.remove('hidden');
        el('terrain').disabled = true;
        show(1);
        resize.observe(canvas.parentElement);
        if (data.terrain?.url !== '/courses/imagery/gungahlin-srtm.png') return;
        const img = new Image();
        img.onload = () => {
            if (token !== attempt || !dialog.open) return;
            relief = img;
            el('terrain').disabled = false;
        };
        img.src = data.terrain.url;
    }
    const invited = new URLSearchParams(location.search).get('course') === 'gungahlin';
    for (const button of document.querySelectorAll('.tour-entry')) {
        if (!invited && button.id !== 'btn-practice-map') continue;
        button.classList.remove('hidden');
        button.addEventListener('click', () => {
            outline = true;
            terrain = false;
            el('loading').classList.remove('hidden');
            el('body').classList.add('hidden');
            dialog.showModal();
            load();
        });
    }
    dialog.addEventListener('close', () => {
        ++attempt;
        resize.disconnect();
        page?.destroy();
        lines.clear();
        page = data = relief = null;
    });
    BLUE_METRES.forEach((_, i) => select.add(new Option(`Hole ${i + 1}`, String(i + 1))));
    select.onchange = () => show(Number(select.value));
    el('prev').onclick = () => show(current === 1 ? 18 : current - 1);
    el('next').onclick = () => show(current % 18 + 1);
    el('close').onclick = () => dialog.close();
    el('retry').onclick = load;
    el('terrain').onclick = () => { terrain = true; drawLayers(); };
    el('course').onclick = () => { terrain = false; drawLayers(); };
    el('fairway').onclick = () => { outline = !outline; drawLayers(); };
    for (const name of ['pan', 'plan', 'actual']) el(name).onclick = () => mode(name);
    el('clear').onclick = () => {
        page.clearMeasure();
        page.clear('intended');
        page.clear('actual');
        mode('pan');
    };
}
