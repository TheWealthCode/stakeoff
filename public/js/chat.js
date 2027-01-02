// Mini chat between the two players. Messages are only ever inserted as text.
import { h, api, attempt, onSubmit } from './ui.js';

export function matchChat(container, matchId) {
  const log = h('div', { class: 'chat-log', role: 'log', 'aria-live': 'polite' });
  const input = h('input', { name: 'text', maxlength: 200, placeholder: 'Say something…', 'aria-label': 'Chat message', autocomplete: 'off' });
  const form = h('form', { class: 'chat-form' }, input, h('button', { class: 'btn' }, 'Send'));
  const body = h('div', {}, log, form, h('p', { class: 'muted chat-note' }, 'Be respectful. A moderator can read this chat if the match is disputed.'));
  let seen = 0, mine = null, loading = false;
  const hide = h('button', { type: 'button', class: 'btn alt small', 'aria-expanded': 'true', onclick: () => {
    body.hidden = !body.hidden;
    hide.textContent = body.hidden ? 'Show chat' : 'Hide chat';
    hide.setAttribute('aria-expanded', String(!body.hidden));
    if (!body.hidden) log.scrollTop = log.scrollHeight;
  } }, 'Hide chat');
  container.replaceChildren(h('section', { class: 'card chat' }, h('div', { class: 'chat-head' }, h('h3', {}, 'Match chat'), hide), body));

  function show(data) {
    seen = data.chatSeq;
    log.replaceChildren(...data.messages.map(m => h('p', { class: m.id === mine ? 'own' : '' }, h('b', {}, `${m.name}: `), m.text)));
    if (!data.messages.length) log.append(h('p', { class: 'muted' }, 'No messages yet.'));
    log.scrollTop = log.scrollHeight;
  }
  onSubmit(form, async () => {
    const text = input.value.trim();
    if (!text) return;
    show(await api(`matches/${matchId}/chat`, { text }));
    input.value = '';
  });

  return {
    // Called after every poll; fetches only when there is something new.
    async sync(seq, userId, open) {
      mine = userId;
      form.hidden = !open;
      if (seq === seen && log.hasChildNodes()) return;
      if (loading) return;
      loading = true;
      await attempt(async () => show(await api(`matches/${matchId}/chat`)));
      loading = false;
    },
  };
}
