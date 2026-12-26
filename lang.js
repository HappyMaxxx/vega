/* Words VEGA understands when you type, besides the English ones in widgets.js. Not interface text (that is strings.js):
   these are only ever compared with what the user wrote. Shared by the page and the toolbar popup. */
(function (g) {
'use strict';
const out = {
  // how often, on the goal map: see W.guessWhen
  when: { times: /(\d)\s*(?:[xх×*]|раз\S*|дн\S*)?\s*(?:на|в)\s*тиждень/, weekly: /щотиж|на тиждень/, days: [['понеділ'], ['вівтор'], ['середа', 'середу', 'середи', 'середам'], ['четвер'], ['ятниц'], ['субот'], ['неділ']] },
  // in a new task, after @ and !: see W.parseTask
  task: { today: ['сьогодні'], tomorrow: ['завтра'], week: ['тиждень'], days: [['пн', 'понеділок'], ['вт', 'вівторок'], ['ср', 'середа', 'середу'], ['чт', 'четвер'], ['пт', 'пʼятниця', "п'ятниця", 'п’ятниця', "п'ятницю", 'п’ятницю'], ['сб', 'субота', 'суботу'], ['нд', 'неділя', 'неділю']], high: ['важливо', 'терміново'], low: ['потім', 'неважливо'] },
};
(g.VEGA = g.VEGA || {}).words = out;
if (typeof module !== 'undefined' && module.exports) module.exports = out;
})(typeof globalThis !== 'undefined' ? globalThis : this);
