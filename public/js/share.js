import { toast } from './ui.js';

export async function copyInvite(matchId) {
  const link = `${location.origin}/play.html?match=${encodeURIComponent(matchId)}`;
  try {
    await navigator.clipboard.writeText(link);
    toast('Invite link copied. Paste it to your opponent.');
  } catch {
    // Older browsers, or clipboard access refused.
    const box = document.createElement('textarea');
    box.value = link;
    document.body.append(box);
    box.select();
    const copied = document.execCommand('copy');
    box.remove();
    if (copied) toast('Invite link copied. Paste it to your opponent.');
    else prompt('Copy this invite link:', link);
  }
}
