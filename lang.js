/* Words VEGA understands when you type, besides the English ones in widgets.js. Not interface text (that is strings.js and locales/):
   these are only ever compared with what the user wrote. Shared by the page and the toolbar popup. */
(function (g) {
'use strict';
const sets = {
  uk: {
    // how often, on the goal map: see W.guessWhen
    when: { times: /(\d)\s*(?:[xх×*]|раз\S*|дн\S*)?\s*(?:на|в)\s*тиждень/, weekly: /щотиж|на тиждень/, days: [['понеділ'], ['вівтор'], ['середа', 'середу', 'середи', 'середам'], ['четвер'], ['ятниц'], ['субот'], ['неділ']] },
    // in a new task, after @ and !: see W.parseTask
    task: { today: ['сьогодні'], tomorrow: ['завтра'], week: ['тиждень'], days: [['пн', 'понеділок'], ['вт', 'вівторок'], ['ср', 'середа', 'середу'], ['чт', 'четвер'], ['пт', 'пʼятниця', "п'ятниця", 'п’ятниця', "п'ятницю", 'п’ятницю'], ['сб', 'субота', 'суботу'], ['нд', 'неділя', 'неділю']], high: ['важливо', 'терміново'], low: ['потім', 'неважливо'] },
    // what the areas of a goal map are called, in the order of S.gm.ideas
    ideas: [['здоров', 'тіло', 'спорт', 'фізич'], ['навич', 'навчан', 'англійськ', 'знання'], ['ментал', 'фокус', 'мислен', 'психіч'], ['люди', 'сім', 'родин', 'друзі', 'команд', 'стосунк'], ['рутин', 'дисциплін', 'звичк', 'режим', 'час'], ['гроші', 'фінанс', 'робот', 'кар', 'дохід'], ['характер', 'людян'], ['удач', 'везін', 'вдач']],
  },
  es: {
    when: { times: /(\d)\s*(?:[x×*]|veces|vez|d[ií]as?)?\s*(?:a la|por|cada)\s*semana/, weekly: /semanal|cada semana|a la semana/, days: [['lunes'], ['martes'], ['miércoles', 'miercoles'], ['jueves'], ['viernes'], ['sábado', 'sabado'], ['domingo']] },
    task: { today: ['hoy'], tomorrow: ['mañana', 'manana'], week: ['semana'], days: [['lun', 'lunes'], ['mar', 'martes'], ['mié', 'mie', 'miércoles', 'miercoles'], ['jue', 'jueves'], ['vie', 'viernes'], ['sáb', 'sab', 'sábado', 'sabado'], ['dom', 'domingo']], high: ['alta', 'urgente', 'importante'], low: ['baja', 'luego'] },
  },
  de: {
    when: { times: /(\d)\s*(?:[x×*]|-?mal|tage?)?\s*(?:pro|die|in der|je)\s*woche/, weekly: /wöchentlich|jede woche|pro woche/, days: [['montag'], ['dienstag'], ['mittwoch'], ['donnerstag'], ['freitag'], ['samstag', 'sonnabend'], ['sonntag']] },
    task: { today: ['heute'], tomorrow: ['morgen'], week: ['woche'], days: [['mo', 'montag'], ['di', 'dienstag'], ['mi', 'mittwoch'], ['do', 'donnerstag'], ['fr', 'freitag'], ['sa', 'samstag'], ['so', 'sonntag']], high: ['hoch', 'wichtig', 'dringend'], low: ['niedrig', 'später'] },
  },
  fr: {
    when: { times: /(\d)\s*(?:[x×*]|fois|jours?)?\s*(?:par|\/)\s*semaine/, weekly: /hebdomadaire|chaque semaine|par semaine/, days: [['lundi'], ['mardi'], ['mercredi'], ['jeudi'], ['vendredi'], ['samedi'], ['dimanche']] },
    task: { today: ["aujourd'hui", 'aujourd’hui', 'auj'], tomorrow: ['demain'], week: ['semaine'], days: [['lun', 'lundi'], ['mar', 'mardi'], ['mer', 'mercredi'], ['jeu', 'jeudi'], ['ven', 'vendredi'], ['sam', 'samedi'], ['dim', 'dimanche']], high: ['haute', 'urgent', 'important'], low: ['basse', 'plustard'] },
  },
  pt: {
    when: { times: /(\d)\s*(?:[x×*]|vezes|vez|dias?)?\s*(?:por|na|a cada)\s*semana/, weekly: /semanal|toda semana|por semana/, days: [['segunda'], ['terça', 'terca'], ['quarta'], ['quinta'], ['sexta'], ['sábado', 'sabado'], ['domingo']] },
    task: { today: ['hoje'], tomorrow: ['amanhã', 'amanha'], week: ['semana'], days: [['seg', 'segunda'], ['ter', 'terça', 'terca'], ['qua', 'quarta'], ['qui', 'quinta'], ['sex', 'sexta'], ['sáb', 'sab', 'sábado', 'sabado'], ['dom', 'domingo']], high: ['alta', 'urgente', 'importante'], low: ['baixa', 'depois'] },
  },
};
// English always works, Ukrainian too; the language of the interface adds its own.
const cur = g.VEGA && g.VEGA.S ? g.VEGA.S.lang : 'en', mine = ['uk', ...(sets[cur] && cur !== 'uk' ? [cur] : [])].map(l => sets[l]);
const join = f => mine.flatMap(s => f(s.task));
const out = {
  sets, when: mine.map(s => s.when), ideas: cur === 'en' || cur === 'uk' ? sets.uk.ideas : [],
  task: { today: join(t => t.today), tomorrow: join(t => t.tomorrow), week: join(t => t.week), high: join(t => t.high), low: join(t => t.low), days: [0, 1, 2, 3, 4, 5, 6].map(i => join(t => t.days[i])) },
};
(g.VEGA = g.VEGA || {}).words = out;
if (typeof module !== 'undefined' && module.exports) module.exports = out;
})(typeof globalThis !== 'undefined' ? globalThis : this);
