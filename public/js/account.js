import { $, h, api, layout, toast, attempt, onSubmit, referralCode } from './ui.js';
import { copyText } from './share.js';

const app = $('#app');
const me = await layout();
// Return to an invite link after signing in.
const invite = new URLSearchParams(location.search).get('match');
const after = invite ? `/play.html?match=${encodeURIComponent(invite)}` : '/play.html';
const field = (label, name, type = 'text', extra = {}) => h('label', {}, label, h('input', { name, type, required: true, ...extra }));
const form = (title, fields, button, submit, card = false) => {
  const node = h('form', { class: card ? 'card' : '', 'aria-label': title }, card ? h('h3', {}, title) : '', ...fields, h('button', { class: 'btn' }, button));
  onSubmit(node, submit);
  return node;
};

if (!me.user) {
  const views = {
    signin: form('Sign in', [field('Email', 'email', 'email', { autocomplete: 'email' }),
      field('Password', 'password', 'password', { autocomplete: 'current-password' })], 'Sign in',
    async f => { await api('auth/login', f); location.href = after; }),
    register: form('Create account', [field('Player name', 'name', 'text', { minlength: 3, maxlength: 20 }),
      field('Email', 'email', 'email', { autocomplete: 'email' }),
      field('Password (8+ characters)', 'password', 'password', { minlength: 8, autocomplete: 'new-password' }),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'adult', required: true }), 'I am 18 or older')], 'Create account',
    async f => {
      await api('auth/register', { ...f, adult: f.adult === 'on', ref: referralCode() || undefined });
      try { localStorage.removeItem('so-ref'); } catch { /* nothing stored */ }
      location.href = after;
    }),
    reset: form('Reset password', [h('p', { class: 'muted' }, 'Ask an administrator for a reset code, then enter it here.'),
      field('Email', 'email', 'email'), field('Reset code', 'code'),
      field('New password', 'password', 'password', { minlength: 8, autocomplete: 'new-password' })], 'Reset password',
    async f => { await api('auth/reset', f); toast('Password changed. You can sign in now.'); show('signin'); }),
  };
  const tab = (view, label) => h('button', { type: 'button', 'data-view': view, onclick: () => show(view) }, label);
  const tabs = h('div', { class: 'auth-tabs' }, tab('signin', 'Sign in'), tab('register', 'Create account'));
  const forgot = h('button', { type: 'button', class: 'linklike', onclick: () => show('reset') }, 'Forgot password?');
  function show(view) {
    for (const [name, node] of Object.entries(views)) node.hidden = name !== view;
    for (const button of tabs.children) button.setAttribute('aria-pressed', String(button.dataset.view === view));
    forgot.hidden = view !== 'signin';
  }
  app.replaceChildren(h('div', { class: 'card auth' }, h('h1', {}, 'Account'),
    me.offline ? h('p', {}, 'The server cannot be reached right now.') : '',
    tabs, ...Object.values(views), forgot));
  show(invite || new URLSearchParams(location.search).has('ref') ? 'register' : 'signin');
} else {
  const { user } = me;
  const rows = (items, map, empty) => items.length
    ? h('div', { class: 'tablewrap' }, h('table', {}, h('tbody', {}, items.map(map)))) : h('p', { class: 'muted' }, empty);
  const when = t => new Date(t).toLocaleString();
  const referral = h('section', { class: 'card' }, h('h3', {}, 'Refer friends'), h('p', { class: 'muted' }, 'Loading…'));
  attempt(async () => {
    const data = await api('referrals');
    const link = `${location.origin}/account.html?ref=${data.code}`;
    const day = t => new Date(t).toLocaleDateString();
    referral.replaceChildren(h('h3', {}, 'Refer friends'),
      h('p', {}, 'Share your link. For 2 months after a friend joins, you get half of the fee taken from every match they win.'),
      h('div', { class: 'row' }, h('input', { class: 'ref-link', readonly: true, value: link, 'aria-label': 'Your referral link' }),
        h('button', { type: 'button', class: 'btn', onclick: () => copyText(link, 'Referral link copied') }, 'Copy link')),
      h('p', {}, h('b', {}, `${data.total} coins earned`), ` from ${data.people.length} ${data.people.length === 1 ? 'referral' : 'referrals'}`),
      data.people.length ? h('div', { class: 'tablewrap' }, h('table', {},
        h('thead', {}, h('tr', {}, ['Player', 'Joined', 'Rewards until', 'Earned'].map(t => h('th', {}, t)))),
        h('tbody', {}, data.people.map(p => h('tr', {},
          [p.name, day(p.joined), p.until > Date.now() ? day(p.until) : 'ended', p.earned].map(v => h('td', {}, String(v))))))))
        : h('p', { class: 'muted' }, 'No one has joined with your link yet.'));
  });
  app.replaceChildren(h('h1', {}, user.name),
    h('p', { class: 'muted' }, `${user.email} · ${user.role} · ${user.wins} won, ${user.losses} lost, ${user.draws} drawn`),
    h('p', {}, h('button', { class: 'btn alt', onclick: async () => { await api('auth/logout', {}); location.href = '/'; } }, 'Sign out')),
    referral,
    h('section', { class: 'card' }, h('h3', {}, 'Notifications'), rows(me.notifications, n => h('tr', {},
      h('td', {}, when(n.at)), h('td', {}, n.matchId ? h('a', { href: `/play.html?match=${n.matchId}` }, n.text) : n.text)), 'Nothing yet.')),
    h('section', { class: 'card' }, h('h3', {}, 'Coin history'), rows(me.ledger, e => h('tr', {},
      h('td', {}, when(e.at)), h('td', {}, e.reason), h('td', {}, `${e.amount > 0 ? '+' : ''}${e.amount}`)), 'Nothing yet.')),
    form('Change password', [field('Current password', 'current', 'password'),
      field('New password', 'next', 'password', { minlength: 8, autocomplete: 'new-password' })], 'Change password',
    async f => { await api('auth/password', f); toast('Password changed'); }, true));
}
