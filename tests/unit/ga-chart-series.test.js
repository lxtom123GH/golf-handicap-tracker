import { it, expect, vi, beforeEach } from 'vitest';
const calls=vi.hoisted(()=>[]);
vi.mock('../../src/firebase-config.js',()=>({db:{},auth:{},functions:{}}));
vi.mock('chart.js/auto',()=>({default:vi.fn(function(_canvas,config){calls.push(config);this.destroy=vi.fn();})}));
import { renderTrendChart, renderRoundsHistory, UI } from '../../src/ui.js';
import { renderTrendChart as renderHandicapChart } from '../../src/whs.js';
const rounds=['p','a','b','c','d','e','f'].map(id=>({id,adjustedGross:id==='p'?0:5,rating:0,slope:113,holesPlayed:9,date:'2026-01-01'}));
beforeEach(()=>{calls.length=0;document.body.innerHTML='<canvas id="handicap-chart"></canvas><div id="chart-no-data"></div>';});
it('UI chart plots completed pairs once and omits the unpaired nine',()=>{
 renderTrendChart(rounds);expect(calls.at(-1).data.datasets[0].data).toEqual([10,10,10]);
});
it('WHS chart uses the same completed series',()=>{
 renderHandicapChart(rounds);expect(calls.at(-1).data.datasets[0].data).toEqual([10,10,10]);
});

const charts = [['UI', renderTrendChart], ['WHS', renderHandicapChart]];
it.each(charts)('%s preserves chronological chart bytes across date representations', (_, render) => {
    const dates = [
        '2026-01-01T23:30:00Z', new Date(2025, 8, 3), { toDate: () => new Date(2024, 1, 29) },
        'unreadable', null, 0
    ];
    const rows = dates.map((date, i) => ({
        id: String(i), adjustedGross: 82 + i, rating: 72, slope: 113, holesPlayed: 18, date
    }));
    const expected = dates.map(date => {
        const day = date?.toDate ? date.toDate() : new Date(date);
        return day.toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });
    }).reverse();
    render(rows);
    const { labels, datasets } = calls.at(-1).data;
    expect(JSON.stringify([labels, datasets[0].data])).toBe(JSON.stringify([expected, [15, 14, 13, 12, 11, 10]]));
});

it.each(charts)('%s avoids per-point locale setup for valid dates', (_, render) => {
    const perDate = vi.spyOn(Date.prototype, 'toLocaleDateString');
    try {
        render(rounds);
        expect(perDate).not.toHaveBeenCalled();
    } finally {
        perDate.mockRestore();
    }
});

it('history labels a pending component and marks both parts of a used pair',()=>{
 document.body.innerHTML='<table><tbody id="history-tbody"></tbody></table>';
 UI.historyTbody=document.getElementById('history-tbody');
 renderRoundsHistory(rounds,['a','b']);
 expect(document.querySelectorAll('.asterisk-highlight')).toHaveLength(2);
 expect(UI.historyTbody.textContent).toContain('Pending another nine');
 expect(UI.historyTbody.textContent).toContain('combined differential 10.0');
});
