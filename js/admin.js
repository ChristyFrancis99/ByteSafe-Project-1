document.querySelectorAll('[data-delete-user]').forEach((button) => button.addEventListener('click', () => {
  const name = button.dataset.deleteName || 'this user';
  if (window.confirm(`Permanently delete ${name}'s account and associated uploaded files? This cannot be undone.`)) {
    document.getElementById(`delete-${button.dataset.deleteUser}`).requestSubmit();
  }
}));
const search = document.getElementById('user-search');
const filter = document.getElementById('status-filter');
function applyUserFilters() {
  const term = (search?.value || '').trim().toLowerCase();
  const status = (filter?.value || '').toLowerCase();
  document.querySelectorAll('[data-user-row]').forEach((row) => {
    row.hidden = !(row.dataset.search.includes(term) && (!status || row.dataset.status === status));
  });
}
search?.addEventListener('input', applyUserFilters);
filter?.addEventListener('change', applyUserFilters);
if (search && !search.disabled) applyUserFilters();

const adminLayout = document.querySelector('.admin-layout');
const themeToggle = document.getElementById('theme-toggle');
let savedAdminTheme = 'light';
try { savedAdminTheme = localStorage.getItem('bytesafe-admin-theme') || 'light'; } catch {}
if (savedAdminTheme === 'dark') {
  adminLayout?.classList.add('dark');
  themeToggle?.classList.add('is-dark');
}
themeToggle?.addEventListener('click', () => {
  const isDark = adminLayout.classList.toggle('dark');
  themeToggle.classList.toggle('is-dark', isDark);
  try { localStorage.setItem('bytesafe-admin-theme', isDark ? 'dark' : 'light'); } catch {}
});

const notificationTrigger = document.getElementById('notification-trigger');
const notificationPopover = document.getElementById('notification-popover');
function setNotificationsOpen(open) {
  if (!notificationTrigger || !notificationPopover) return;
  notificationPopover.hidden = !open;
  notificationTrigger.setAttribute('aria-expanded', String(open));
}
document.addEventListener('click', (event) => {
  if (event.target.closest('#notification-trigger')) {
    setNotificationsOpen(notificationPopover.hidden);
    return;
  }
  if (!event.target.closest('.notification-wrap')) setNotificationsOpen(false);
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') setNotificationsOpen(false);
});
