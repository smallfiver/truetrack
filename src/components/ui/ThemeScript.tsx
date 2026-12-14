// Inline script to set theme before React hydration (prevents flash)
export function ThemeScript() {
  const script = `
(function() {
  try {
    var t = localStorage.getItem('upfiy_theme') || 'dark';
    document.documentElement.setAttribute('data-theme', t);
  } catch(e) {}
})();
`;
  return <script dangerouslySetInnerHTML={{ __html: script }} />;
}
