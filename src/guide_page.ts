import { initAppShell, openAccountMenu } from './app_shell';

initAppShell();

document.getElementById('btn-guide-login')?.addEventListener('click', () => {
  openAccountMenu();
});
