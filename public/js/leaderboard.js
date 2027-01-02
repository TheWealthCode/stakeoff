import { $, h, api, layout, attempt } from './ui.js';
layout();
const data = await attempt(() => api('leaderboard'));
$('#app').replaceChildren(h('h1', {}, 'Leaderboard'), data?.players.length
  ? h('div', { class: 'card tablewrap' }, h('table', {},
    h('thead', {}, h('tr', {}, ['#', 'Player', 'Staked wins', 'All wins', 'Lost', 'Drawn'].map(t => h('th', {}, t)))),
    h('tbody', {}, data.players.map((p, i) => h('tr', {}, [i + 1, p.name, p.ranked, p.wins, p.losses, p.draws].map(v => h('td', {}, String(v))))))))
  : h('p', { class: 'muted' }, data ? 'No staked wins yet. Be the first.' : 'The leaderboard is unavailable right now.'));
