import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

it('Save Practice Session asks for a drill when none has been selected', () => {
    const markup = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html');
    document.body.replaceChildren(markup.getElementById('tab-practice'));
    const picker = document.getElementById('drill-select');
    // Practice populates the picker with an empty placeholder followed by the drills.
    picker.innerHTML = '<option value="" disabled selected>-- Select a Drill --</option>'
        + '<option value="putting_9">Putting (9 Holes)</option>';
    const form = document.getElementById('btn-save-practice').form;
    expect(form.checkValidity()).toBe(false);
    expect(picker.validity.valueMissing).toBe(true);
    picker.selectedIndex = 1;
    expect(form.checkValidity()).toBe(true);
});
