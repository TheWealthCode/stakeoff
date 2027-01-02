import { toast } from './ui.js';

export async function copyText(text, done) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    // Older browsers, or clipboard access refused.
    const box = document.createElement('textarea');
    box.value = text;
    document.body.append(box);
    box.select();
    const copied = document.execCommand('copy');
    box.remove();
    if (copied) toast(done);
    else prompt('Copy this link:', text);
  }
}

export const copyInvite = matchId =>
  copyText(`${location.origin}/play.html?match=${encodeURIComponent(matchId)}`, 'Invite link copied. Paste it to your opponent.');
