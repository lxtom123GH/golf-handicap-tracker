// Only wire the controls under test. The fixture never boots the app.
import { bindWHSForm } from '../../src/app-v4.js';
import { bindSetupToggles } from '../../src/modules/event-binders.js';
import { AppState } from '../../src/state.js';
import { UI } from '../../src/ui.js';
import { COURSE_DATA } from '../../src/course-data.js';

AppState.currentUser = { uid: 'fixture' };
AppState.viewingPlayerId = 'fixture';
UI.playerSelect = null;
COURSE_DATA.Synthetic = {
    Nine: {
        rating: 36, slope: 113, par: 36, pars: Array(9).fill(4),
        physicalHoles: [10, 11, 12, 13, 14, 15, 16, 17, 18],
        strokeIndex: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    },
};
bindWHSForm();
bindSetupToggles();
