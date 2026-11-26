const $ = id => document.getElementById(id)
chrome.runtime.sendMessage({ type: 'status' }, r => {
  if (!r) return
  $('state').textContent = r.state
  $('state').className = r.state === 'connected' ? 'ok' : 'bad'
  $('server').value = r.server
})
$('save').onclick = () => chrome.runtime.sendMessage({ type: 'server', server: $('server').value.trim() || 'http://localhost:4173' }, () => window.close())
