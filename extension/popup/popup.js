const FIREBASE_API_KEY = "AIzaSyBzCY4-GMTp9mFusioltaId6vlGR7OHWEQ";

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function isJson(str) {
  try { JSON.parse(str); return true; }
  catch { return false; }
}

function formatOutput(text) {
  if (isJson(text)) {
    return JSON.stringify(JSON.parse(text), null, 2);
  }
  return text;
}

function getOwnedApiIds(cb) {
  chrome.storage.local.get(['ownedApis'], (r) => cb(r.ownedApis || []));
}
function addOwnedApiId(id) {
  chrome.storage.local.get(['ownedApis'], (r) => {
    const a = r.ownedApis || [];
    if (!a.includes(id)) { a.push(id); chrome.storage.local.set({ ownedApis: a }); }
  });
}
function showSellError(endpointId, msg) {
  const card = document.querySelector(`.custom-api-card[data-api-id="${endpointId}"]`);
  if (!card) return;
  const status = card.querySelector('.sell-status');
  if (!status) return;
  status.textContent = msg;
  status.className = 'sell-status error';
}

function updateApiListing(endpointId, isPublic, price) {
  chrome.storage.local.get(['idToken', 'localId'], (result) => {
    const body = isPublic ? { isPublic, price } : { isPublic };
    fetch(`http://localhost:5000/api/v1/apis/${endpointId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${result.idToken || ''}`,
        'X-User-Id': result.localId || ''
      },
      body: JSON.stringify(body)
    }).then(res => res.json()).then(data => {
      if (data.error) { showSellError(endpointId, data.error); return; }
      loadMyCustomApis();
    }).catch(() => showSellError(endpointId, 'Failed to reach server. Is the backend running on localhost:5000?'));
  });
}

const authSection = document.getElementById('auth-section');
const dashboardSection = document.getElementById('dashboard-section');
const authError = document.getElementById('auth-error');
const emailInput = document.getElementById('email');
const passwordInput = document.getElementById('password');
const loginBtn = document.getElementById('login-btn');
const signupBtn = document.getElementById('signup-btn');
const logoutBtn = document.getElementById('logout-btn');

function showError(message) {
  authError.textContent = message;
  authError.classList.remove('hidden');
}

function hideError() {
  authError.classList.add('hidden');
  authError.textContent = '';
}

function showBuilder() {
  authSection.style.display = 'none';
  dashboardSection.classList.remove('hidden');
  applyTierTheme();
  loadWalletInfo();
  loadMyCustomApis();
  loadNotifications();
  chrome.storage.local.get(['email', 'localId'], (result) => {
    const el = document.getElementById('account-info');
    if (result.email) {
      el.style.display = 'block';
      el.innerHTML = `<span class="email">${escapeHtml(result.email)}</span><span class="uid">${result.localId ? result.localId.substring(0, 12) + '...' : ''}</span>`;
    }
  });
}

function applyTierTheme() {
  chrome.storage.local.get(['userTier'], (result) => {
    const isPaid = result.userTier === 'premium';
    document.body.classList.toggle('paid-theme', isPaid);
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === 'generate'));
    document.querySelectorAll('.tab-content').forEach(c => c.classList.toggle('active', c.id === 'tab-generate'));
    const freeBtn = document.getElementById('tier-free-btn');
    const paidBtn = document.getElementById('tier-paid-btn');
    freeBtn.classList.toggle('active', !isPaid);
    paidBtn.classList.toggle('active', isPaid);
  });
}

function showTab(tabId) {
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tabId));
  document.querySelectorAll('.tab-content').forEach(c => c.classList.toggle('active', c.id === 'tab-' + tabId));
  if (tabId === 'wallet') loadMyCustomApis();
  if (tabId === 'marketplace') loadMarketplaceApis();
  document.getElementById('notification-panel').classList.add('hidden');
}

function loadWalletInfo() {
  chrome.storage.local.get(['idToken', 'localId', 'userTier'], (result) => {
    const isPaid = result.userTier === 'premium';
    const walletDisplay = document.getElementById('wallet-display');
    const trialCount = document.getElementById('trial-count');
    const walletTopup = document.getElementById('wallet-topup');
    const trialInfo = document.getElementById('trial-info');

    if (isPaid) {
      walletDisplay.style.display = 'flex';
      trialCount.style.display = 'none';
      walletTopup.style.display = 'block';
      trialInfo.style.display = 'none';
      fetch('http://localhost:5000/api/v1/wallet', {
        headers: {
          'Authorization': `Bearer ${result.idToken || ''}`,
          'X-User-Id': result.localId || ''
        }
      }).then(r => r.json()).then(data => {
        if (data.wallet) {
          walletDisplay.textContent = `${data.wallet.tokens || 0} tokens`;
        }
      }).catch(() => {});
    } else {
      walletDisplay.style.display = 'none';
      trialCount.style.display = 'block';
      walletTopup.style.display = 'none';
      trialInfo.style.display = 'block';
      fetch('http://localhost:5000/api/v1/wallet', {
        headers: {
          'Authorization': `Bearer ${result.idToken || ''}`,
          'X-User-Id': result.localId || ''
        }
      }).then(r => r.json()).then(data => {
        const used = data.wallet ? (data.wallet.usedGenerations || 0) : 0;
        trialCount.textContent = `${used}/5 APIs used`;
        const progress = document.getElementById('trial-progress');
        progress.innerHTML = '';
        for (let i = 0; i < 5; i++) {
          const dot = document.createElement('div');
          dot.className = 'trial-dot';
          dot.textContent = i + 1;
          if (i < used) dot.classList.add('used');
          else if (i === used) dot.classList.add('current');
          progress.appendChild(dot);
        }
      }).catch(() => {});
    }
  });
}

function showAuth() {
  dashboardSection.classList.add('hidden');
  authSection.style.display = 'flex';
}

function makeAuthRequest(url, email, password) {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true })
  }).then(res => res.json());
}

function setAuthLoading(loading) {
  loginBtn.disabled = loading;
  signupBtn.disabled = loading;
  loginBtn.textContent = loading ? 'Signing in...' : 'Login';
  signupBtn.textContent = loading ? 'Creating account...' : 'Sign Up';
}

loginBtn.addEventListener('click', () => {
  hideError();
  const email = emailInput.value.trim();
  const password = passwordInput.value.trim();
  if (!email || !password) {
    showError('Please enter email and password.');
    return;
  }
  setAuthLoading(true);
  const url = `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${FIREBASE_API_KEY}`;
  makeAuthRequest(url, email, password).then(data => {
    setAuthLoading(false);
    if (data.error) {
      showError(data.error.message);
      return;
    }
    const email = emailInput.value.trim();
    chrome.storage.local.set({ idToken: data.idToken, localId: data.localId, email }, () => {
      chrome.storage.local.get(['userTier'], (tierResult) => {
        if (!tierResult.userTier) {
          chrome.storage.local.set({ userTier: 'trial', apisGenerated: 0 }, showBuilder);
        } else {
          showBuilder();
        }
      });
    });
  }).catch(() => {
    setAuthLoading(false);
    showError('Network error. Please try again.');
  });
});

signupBtn.addEventListener('click', () => {
  hideError();
  const email = emailInput.value.trim();
  const password = passwordInput.value.trim();
  if (!email || !password) {
    showError('Please enter email and password.');
    return;
  }
  setAuthLoading(true);
  const url = `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${FIREBASE_API_KEY}`;
  makeAuthRequest(url, email, password).then(data => {
    setAuthLoading(false);
    if (data.error) {
      showError(data.error.message);
      return;
    }
    chrome.storage.local.set({ idToken: data.idToken, localId: data.localId, email, userTier: 'trial', apisGenerated: 0 }, () => {
      showBuilder();
    });
  }).catch(() => {
    setAuthLoading(false);
    showError('Network error. Please try again.');
  });
});

document.getElementById('open-tab-btn').addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('popup/popup.html?mode=tab') });
});

logoutBtn.addEventListener('click', () => {
  chrome.storage.local.remove(['idToken', 'localId', 'userTier'], () => {
    showAuth();
    emailInput.value = '';
    passwordInput.value = '';
    hideError();
  });
});

const myDeployedApis = document.getElementById('my-custom-apis');

function loadMyCustomApis() {
  chrome.storage.local.get(['idToken', 'localId'], (result) => {
    const listEl = document.getElementById('deployed-list');
    const emptyEl = document.querySelector('.empty-state');

    if (!result.idToken && !result.localId) return;

    fetch('http://localhost:5000/api/v1/my-apis', {
      headers: {
        'Authorization': `Bearer ${result.idToken || ''}`,
        'X-User-Id': result.localId || ''
      }
    })
      .then(res => res.json())
      .then(data => {
        const apis = data.apis || data || [];
        if (apis.length === 0) {
          listEl.innerHTML = '';
          if (emptyEl) emptyEl.style.display = 'block';
          return;
        }

        if (emptyEl) emptyEl.style.display = 'none';
        const baseUrl = 'http://localhost:5000';
        listEl.innerHTML = apis.map(api => {
          const onMarket = api.isPublic === true || api.isPublic === 'true';
          const endpointUrl = `${baseUrl}/api/v1/execute/${api.id}`;
          const safeDocs = escapeHtml(api.documentation || '');
          const safeName = escapeHtml(api.name);
          return `
          <div class="custom-api-card" data-api-id="${api.id}" data-public="${onMarket}">
            <div class="api-card-header" style="display:flex; justify-content:space-between; align-items:center;">
              <div style="display:flex; align-items:center; gap:8px;">
                <h4 style="margin:0; color:#3b82f6; font-size:14px;">${safeName}</h4>
                ${onMarket ? '<span class="market-badge" style="font-size:9px; padding:2px 8px; border-radius:9999px; background:rgba(212,160,23,0.15); color:#d4a017; border:1px solid rgba(212,160,23,0.3); font-weight:700; text-transform:uppercase; letter-spacing:0.3px;">On Market</span>' : ''}
              </div>
              <div style="display:flex; align-items:center; gap:6px;">
                <button class="market-action-btn" title="${onMarket ? 'Remove from marketplace' : 'List on marketplace'}" style="display:flex; align-items:center; gap:4px; padding:4px 8px; border-radius:4px; border:1px solid #374151; background:transparent; cursor:pointer; font-size:10px; font-weight:600; transition:all 0.15s;">
                  ${onMarket ? '<span style="color:#ef4444;">Remove</span>' : '<span style="color:#10b981;">Sell</span>'}
                </button>
                <button class="delete-endpoint-btn" title="Delete this API" style="display:flex; align-items:center; justify-content:center; width:26px; height:26px; border-radius:4px; border:1px solid #374151; background:transparent; color:#9ca3af; cursor:pointer;">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                </button>
              </div>
            </div>

            ${safeDocs ? `<div style="margin-top:8px;font-size:12px;color:var(--text-secondary);line-height:1.6;padding:8px 10px;background:rgba(0,0,0,0.2);border-radius:6px;white-space:pre-wrap;">${safeDocs.replace(/\n/g, '<br>')}</div>` : ''}

            <div class="endpoint-row" style="display:flex; align-items:center; gap:6px; margin:6px 0;">
              <code class="endpoint-url-box" style="flex:1; padding:6px 10px; border-radius:6px; border:1px solid #374151; background:#0d1117; color:#7ee787; font-family:'SF Mono','Fira Code','Cascadia Code',monospace; font-size:11px; outline:none; cursor:default; user-select:all;">${endpointUrl}</code>
              <button class="copy-url-btn" title="Copy endpoint URL" style="display:flex; align-items:center; justify-content:center; width:30px; height:30px; border-radius:6px; border:1px solid #374151; background:transparent; color:#9ca3af; cursor:pointer; flex-shrink:0; transition:all 0.15s;">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
              </button>
            </div>

            <div class="sell-panel" style="display:none; margin-bottom:8px; padding:10px; background:#1a1a20; border:1px solid #374151; border-radius:8px;">
              <label style="font-size:12px; color:#9ca3af; font-weight:600; display:block; margin-bottom:6px;">Set Price (Token)</label>
              <input type="number" class="sell-price" min="0" step="0.01" placeholder="e.g. 10" style="width:100%; padding:8px 10px; border-radius:6px; border:1px solid #374151; background:#121214; color:white; font-size:13px; outline:none; margin-bottom:10px; box-sizing:border-box; -moz-appearance:textfield;">
              <label class="sell-agreement" style="display:flex; align-items:center; gap:8px; font-size:12px; color:#9ca3af; cursor:pointer; margin-bottom:10px;">
                <input type="checkbox" class="sell-checkbox" style="accent-color:#10b981;">
                I agree to list this API on the marketplace for public use
              </label>
              <div class="sell-status"></div>
              <div style="display:flex; gap:8px;">
                <button class="sell-cancel-btn" style="flex:1; padding:8px; border-radius:6px; border:1px solid #374151; background:transparent; color:#9ca3af; font-size:12px; font-weight:600; cursor:pointer;">Cancel</button>
                <button class="sell-confirm-btn" disabled style="flex:1; padding:8px; border-radius:6px; border:none; background:#374151; color:#6b7280; font-size:12px; font-weight:700; cursor:not-allowed;">List on Marketplace</button>
              </div>
            </div>

            <div class="delete-panel" style="display:none; margin-bottom:8px; padding:10px; background:#1a1a20; border:1px solid #ef4444; border-radius:8px;">
              <p style="margin:0 0 8px; font-size:12px; color:#ef4444; font-weight:600;">Delete "${escapeHtml(api.name)}"? This cannot be undone.</p>
              <div style="display:flex; gap:8px;">
                <button class="delete-cancel-btn" style="flex:1; padding:8px; border-radius:6px; border:1px solid #374151; background:transparent; color:#9ca3af; font-size:12px; font-weight:600; cursor:pointer;">Cancel</button>
                <button class="delete-confirm-btn" style="flex:1; padding:8px; border-radius:6px; border:none; background:#ef4444; color:white; font-size:12px; font-weight:700; cursor:pointer;">Delete</button>
              </div>
            </div>

            <div class="sandbox-console">
              <div class="sandbox-header">
                <label>Live Sandbox Tester</label>
                <button class="sandbox-clear-btn" title="Clear output">Clear</button>
              </div>
              <div class="sandbox-input-row">
                <input type="text" class="sandbox-input" placeholder='Type test input (e.g. "Hello")...' />
                <button class="sandbox-run-btn" data-id="${api.id}">
                  <span class="spinner"></span>
                  <span class="btn-text">Run</span>
                </button>
              </div>
              <div class="sandbox-output"></div>
            </div>
          </div>
        `}).join('');
        listEl.querySelectorAll('.delete-endpoint-btn').forEach(btn => {
          btn.addEventListener('click', () => {
            const card = btn.closest('.custom-api-card');
            const delPanel = card.querySelector('.delete-panel');
            const sellPanel = card.querySelector('.sell-panel');
            if (sellPanel) sellPanel.style.display = 'none';
            delPanel.style.display = delPanel.style.display === 'none' ? 'block' : 'none';
          });
        });
        listEl.querySelectorAll('.delete-cancel-btn').forEach(btn => {
          btn.addEventListener('click', () => {
            btn.closest('.custom-api-card').querySelector('.delete-panel').style.display = 'none';
          });
        });
        listEl.querySelectorAll('.delete-confirm-btn').forEach(btn => {
          btn.addEventListener('click', () => {
            const card = btn.closest('.custom-api-card');
            const endpointId = card.getAttribute('data-api-id');
            chrome.storage.local.get(['idToken', 'localId'], (result) => {
              fetch(`http://localhost:5000/api/v1/apis/${endpointId}`, {
                method: 'DELETE',
                headers: {
                  'Authorization': `Bearer ${result.idToken || ''}`,
                  'X-User-Id': result.localId || ''
                }
              }).then(res => res.json()).then(data => {
                if (data.error) { showSellError(endpointId, data.error); return; }
                loadMyCustomApis();
              }).catch(() => showSellError(endpointId, 'Failed to delete. Server unreachable.'));
            });
          });
        });
        listEl.querySelectorAll('.market-action-btn').forEach(btn => {
          btn.addEventListener('click', () => {
            const card = btn.closest('.custom-api-card');
            const endpointId = card.getAttribute('data-api-id');
            const isPublic = card.getAttribute('data-public') === 'true';
            const panel = card.querySelector('.sell-panel');
            const priceInput = panel.querySelector('.sell-price');
            const checkbox = panel.querySelector('.sell-checkbox');
            const confirmBtn = panel.querySelector('.sell-confirm-btn');
            const cancelBtn = panel.querySelector('.sell-cancel-btn');

            if (isPublic) {
              updateApiListing(endpointId, false, 0);
            } else {
              panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
              if (panel.style.display === 'block') {
                priceInput.value = '';
                checkbox.checked = false;
                confirmBtn.disabled = true;
                confirmBtn.style.background = '#374151';
                confirmBtn.style.color = '#6b7280';
                confirmBtn.style.cursor = 'not-allowed';
                priceInput.focus();
              }
            }
          });
        });
        listEl.querySelectorAll('.sell-price').forEach(inp => {
          inp.addEventListener('input', () => {
            const panel = inp.closest('.sell-panel');
            const price = parseFloat(inp.value);
            const checkbox = panel.querySelector('.sell-checkbox');
            const confirmBtn = panel.querySelector('.sell-confirm-btn');
            const valid = !isNaN(price) && price >= 0 && checkbox.checked;
            confirmBtn.disabled = !valid;
            if (valid) {
              confirmBtn.style.background = 'linear-gradient(135deg, #059669, #10b981)';
              confirmBtn.style.color = 'white';
              confirmBtn.style.cursor = 'pointer';
            } else {
              confirmBtn.style.background = '#374151';
              confirmBtn.style.color = '#6b7280';
              confirmBtn.style.cursor = 'not-allowed';
            }
          });
        });
        listEl.querySelectorAll('.sell-checkbox').forEach(cb => {
          cb.addEventListener('change', () => {
            const panel = cb.closest('.sell-panel');
            const price = parseFloat(panel.querySelector('.sell-price').value);
            const confirmBtn = panel.querySelector('.sell-confirm-btn');
            const valid = !isNaN(price) && price >= 0 && cb.checked;
            confirmBtn.disabled = !valid;
            if (valid) {
              confirmBtn.style.background = 'linear-gradient(135deg, #059669, #10b981)';
              confirmBtn.style.color = 'white';
              confirmBtn.style.cursor = 'pointer';
            } else {
              confirmBtn.style.background = '#374151';
              confirmBtn.style.color = '#6b7280';
              confirmBtn.style.cursor = 'not-allowed';
            }
          });
        });
        listEl.querySelectorAll('.sell-cancel-btn').forEach(btn => {
          btn.addEventListener('click', () => {
            const panel = btn.closest('.sell-panel');
            panel.style.display = 'none';
          });
        });
        listEl.querySelectorAll('.sell-confirm-btn').forEach(btn => {
          btn.addEventListener('click', () => {
            if (btn.disabled) return;
            const panel = btn.closest('.sell-panel');
            const card = btn.closest('.custom-api-card');
            const endpointId = card.getAttribute('data-api-id');
            const price = parseFloat(panel.querySelector('.sell-price').value);
            updateApiListing(endpointId, true, price);
          });
        });
        listEl.querySelectorAll('.copy-url-btn').forEach(btn => {
          btn.addEventListener('click', () => {
            const code = btn.closest('.endpoint-row').querySelector('code');
            navigator.clipboard.writeText(code.textContent).then(() => {
              const orig = btn.innerHTML;
              btn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
              setTimeout(() => btn.innerHTML = orig, 1500);
            });
          });
        });
      })
      .catch(() => {});
  });
}

function deployApi(apiConfig) {
  return new Promise((resolve, reject) => {
    chrome.storage.local.get(['userTier', 'apisGenerated', 'idToken', 'localId'], (result) => {
      if (result.userTier === 'trial' && (result.apisGenerated || 0) >= 5) {
        reject('Free Trial Limit Reached! Please switch to Premium.');
        return;
      }

      fetch('http://localhost:5000/api/v1/apis/deploy', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${result.idToken || ''}`,
          'X-User-Id': result.localId || '',
          'X-User-Tier': result.userTier || 'trial'
        },
        body: JSON.stringify({
          name: apiConfig.name,
          fixedContext: apiConfig.fixedContext,
          variablePrompt: apiConfig.variablePrompt,
          price: 0,
          isPublic: false
        })
      })
        .then(res => res.json())
        .then(data => {
          if (data.error) { reject(data.error); return; }
          if (result.userTier === 'trial') {
            chrome.storage.local.set({ apisGenerated: (result.apisGenerated || 0) + 1 });
          }
          loadMyCustomApis();
          loadWalletInfo();
          resolve(data);
        })
        .catch(() => reject('Failed to connect to server. Make sure the backend is running.'));
    });
  });
}

// --- Chat Logic ---

const CHAT_STORAGE_KEY = 'chatMessages';

const chatMessages = document.getElementById('chat-messages');
const chatInput = document.getElementById('chat-input');
const chatSendBtn = document.getElementById('chat-send-btn');

function addChatMessage(html, className) {
  const div = document.createElement('div');
  div.className = `chat-msg ${className}`;
  div.innerHTML = html;
  chatMessages.appendChild(div);
  div.scrollIntoView({ block: 'end', behavior: 'smooth' });
  saveChatState();
}

function addTypingIndicator() {
  const div = document.createElement('div');
  div.className = 'chat-msg ai typing';
  div.id = 'chat-typing';
  div.innerHTML = '<div class="chat-ai-avatar"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a4 4 0 0 1 4 4v2a4 4 0 0 1-8 0V6a4 4 0 0 1 4-4z"/><path d="M19.1 9A7 7 0 0 1 5 9"/><path d="M12 22v-4"/><path d="M8 22h8"/></svg></div><div class="chat-ai-msg"><span class="typing-dots"><span>.</span><span>.</span><span>.</span></span></div>';
  chatMessages.appendChild(div);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

function removeTypingIndicator() {
  const el = document.getElementById('chat-typing');
  if (el) el.remove();
}

function renderApiCard(msg) {
  const api = msg.api;
  const safeName = escapeHtml(api.name);
  const safeContext = escapeHtml(api.fixedContext);
  const safePrompt = escapeHtml(api.variablePrompt);
  const safeDocs = escapeHtml(api.documentation || '');
  const apiData = encodeURIComponent(JSON.stringify(api)).replace(/'/g, '%27');
  const isRefined = msg.type === 'refined';

  return `
    <div class="chat-ai-avatar">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a4 4 0 0 1 4 4v2a4 4 0 0 1-8 0V6a4 4 0 0 1 4-4z"/><path d="M19.1 9A7 7 0 0 1 5 9"/><path d="M12 22v-4"/><path d="M8 22h8"/></svg>
    </div>
    <div class="chat-ai-msg api-card-msg">
      ${escapeHtml(msg.message)}
      <div class="chat-api-card" data-api-config="${apiData}">
        <div class="chat-api-badge">${isRefined ? '🔄 Updated' : '✨ New API'}</div>
        <div class="chat-api-name">${safeName}</div>

        <div class="chat-api-section">
          <div class="chat-api-section-title">Fixed Context</div>
          <div class="chat-api-code">${safeContext}</div>
        </div>

        <div class="chat-api-section">
          <div class="chat-api-section-title">Variable Prompt</div>
          <div class="chat-api-code">${safePrompt}</div>
        </div>

        <div class="chat-api-section">
          <div class="chat-api-section-title">Documentation</div>
          <div class="chat-api-docs">${safeDocs.replace(/\n/g, '<br>')}</div>
        </div>

        <div class="chat-api-sandbox">
          <div class="sandbox-console" style="margin:0;border:1px solid #374151;">
            <div class="sandbox-header">
              <label>Live Sandbox Tester</label>
              <button class="sandbox-clear-btn">Clear</button>
            </div>
            <div class="sandbox-input-row">
              <input type="text" class="sandbox-input" placeholder="Type test input..." />
              <button class="sandbox-run-btn" data-api-config="${apiData}"><span class="spinner"></span><span class="btn-text">Run</span></button>
            </div>
            <div class="sandbox-output"></div>
          </div>
        </div>

        <div class="chat-api-actions">
          <button class="chat-approve-btn" data-api-config="${apiData}">✅ Approve &amp; Deploy</button>
        </div>
        <div class="chat-api-status"></div>
      </div>
    </div>`;
}

function addUserMessage(text) {
  addChatMessage(`<div class="chat-user-msg">${escapeHtml(text)}</div>`, 'user');
}

function addAiQuestion(text, options) {
  let html = `<div class="chat-ai-avatar"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a4 4 0 0 1 4 4v2a4 4 0 0 1-8 0V6a4 4 0 0 1 4-4z"/><path d="M19.1 9A7 7 0 0 1 5 9"/><path d="M12 22v-4"/><path d="M8 22h8"/></svg></div><div class="chat-ai-msg">${escapeHtml(text)}`;
  if (options && options.length > 0) {
    const allOptions = options.filter(o => o.toLowerCase() !== 'custom answer');
    allOptions.push('Custom answer');
    html += `<div class="chat-options">${allOptions.map(o => `<button class="chat-option-btn" data-value="${escapeHtml(o)}">${escapeHtml(o)}</button>`).join('')}</div>`;
  }
  html += '</div>';
  addChatMessage(html, 'ai');
}

function addApiResponse(msg) {
  addChatMessage(renderApiCard(msg), 'ai');
  if (chatDeployed) {
    const card = chatMessages.querySelector('.chat-api-card:last-child');
    if (card) {
      const btn = card.querySelector('.chat-approve-btn');
      const status = card.querySelector('.chat-api-status');
      if (btn) btn.disabled = true;
      if (status) {
        status.className = 'chat-api-status error';
        status.textContent = 'Already deployed from this chat. Start a new chat to deploy another.';
      }
    }
  }
}

function getChatHistory() {
  const items = chatMessages.querySelectorAll('.chat-msg:not(.ai-welcome)');
  const history = [];
  items.forEach(item => {
    if (item.classList.contains('user')) {
      const text = item.querySelector('.chat-user-msg');
      if (text) history.push({ role: 'user', content: text.textContent });
    } else if (item.classList.contains('ai') && !item.classList.contains('typing')) {
      const text = item.querySelector('.chat-ai-msg');
      if (text) {
        const cloned = text.cloneNode(true);
        const cards = cloned.querySelectorAll('.chat-api-card');
        cards.forEach(c => c.remove());
        const options = cloned.querySelector('.chat-options');
        if (options) options.remove();
        const btnText = cloned.querySelector('.chat-refine-btn');
        if (btnText) btnText.remove();
        const content = cloned.textContent.trim();
        if (content) history.push({ role: 'assistant', content });
      }
    }
  });
  return history;
}

function saveChatState() {
  const items = chatMessages.querySelectorAll('.chat-msg:not(.ai-welcome):not(.typing)');
  const messages = [];
  items.forEach(item => {
    messages.push({
      className: item.className,
      html: item.innerHTML
    });
  });
  chrome.storage.local.set({ [CHAT_STORAGE_KEY]: messages });
}

function loadChatState() {
  chrome.storage.local.get([CHAT_STORAGE_KEY], (result) => {
    const messages = result[CHAT_STORAGE_KEY];
    if (messages && messages.length > 0) {
      const existing = chatMessages.querySelectorAll('.chat-msg:not(.ai-welcome)');
      existing.forEach(el => el.remove());
      messages.forEach(msg => {
        const div = document.createElement('div');
        div.className = msg.className;
        div.innerHTML = msg.html;
        chatMessages.appendChild(div);
      });
      const last = chatMessages.lastElementChild;
      if (last) last.scrollIntoView({ block: 'end' });
    }
  });
}

function clearChat() {
  chatDeployed = false;
  const items = chatMessages.querySelectorAll('.chat-msg:not(.ai-welcome)');
  items.forEach(el => el.remove());
  chrome.storage.local.remove(CHAT_STORAGE_KEY, () => {
    chatInput.focus();
  });
}

async function sendChatMessage() {
  const text = chatInput.value.trim();
  if (!text) return;

  chatInput.value = '';
  chatSendBtn.disabled = true;

  addUserMessage(text);
  addTypingIndicator();

  const history = getChatHistory();

  try {
    const res = await fetch('http://localhost:5000/api/v1/apis/converse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: history })
    });
    const data = await res.json();

    removeTypingIndicator();

    if (data.error) {
      addAiQuestion(`Sorry, I ran into an issue: ${escapeHtml(data.error)}`);
      chatSendBtn.disabled = false;
      return;
    }

    if (data.type === 'question') {
      addAiQuestion(data.message, data.options);
    } else if (data.type === 'generated' || data.type === 'refined') {
      addApiResponse(data);
    } else {
      addAiQuestion(data.message || 'Got that! What else can you tell me?');
    }
  } catch (err) {
    removeTypingIndicator();
    addAiQuestion('Sorry, I lost connection to the server. Is the backend running?');
  }

  chatSendBtn.disabled = false;
  chatInput.focus();
}

chatSendBtn.addEventListener('click', sendChatMessage);
chatInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendChatMessage();
  }
});

document.getElementById('new-chat-btn').addEventListener('click', () => {
  if (confirm('Start a new chat? This will clear the current conversation.')) {
    clearChat();
  }
});

let chatDeployed = false;

document.addEventListener('click', async (e) => {
  const approveBtn = e.target.closest('.chat-approve-btn');
  if (approveBtn) {
    const apiCard = approveBtn.closest('.chat-api-card');
    if (!apiCard) return;
    if (chatDeployed) {
      const status = apiCard.querySelector('.chat-api-status');
      status.className = 'chat-api-status error';
      status.textContent = 'Already deployed from this chat. Start a new chat to deploy another.';
      return;
    }
    approveBtn.disabled = true;
    approveBtn.textContent = 'Deploying...';
    const status = apiCard.querySelector('.chat-api-status');
    try {
      const api = JSON.parse(decodeURIComponent(approveBtn.getAttribute('data-api-config')));
      const result = await deployApi(api);
      chatDeployed = true;
      status.className = 'chat-api-status success';
      status.innerHTML = `✅ Deployed! Endpoint: <code>${escapeHtml(result.endpointUrl)}</code> <button class="copy-endpoint-link" data-url="${escapeHtml(result.endpointUrl)}" style="background:none;border:none;color:#3b82f6;cursor:pointer;font-size:11px;">Copy</button>`;
      approveBtn.remove();
    } catch (err) {
      status.className = 'chat-api-status error';
      status.textContent = `Failed: ${err}`;
      approveBtn.disabled = false;
      approveBtn.textContent = '✅ Approve & Deploy';
    }
    return;
  }

  const optionBtn = e.target.closest('.chat-option-btn');
  if (optionBtn) {
    chatInput.value = optionBtn.getAttribute('data-value');
    sendChatMessage();
    return;
  }

  const copyLink = e.target.closest('.copy-endpoint-link');
  if (copyLink) {
    navigator.clipboard.writeText(copyLink.getAttribute('data-url'));
    copyLink.textContent = 'Copied!';
    setTimeout(() => { copyLink.textContent = 'Copy'; }, 2000);
    return;
  }

  const sandboxRunBtn = e.target.closest('.sandbox-run-btn[data-api-config]');
  if (sandboxRunBtn) {
    const card = sandboxRunBtn.closest('.chat-api-card');
    const input = card.querySelector('.sandbox-input');
    const output = card.querySelector('.sandbox-output');
    const text = input.value.trim();
    if (!text) { input.focus(); return; }

    sandboxRunBtn.classList.add('loading');
    sandboxRunBtn.disabled = true;
    output.className = 'sandbox-output show';
    output.innerHTML = '<div class="output-label">Executing...</div>';

    const api = JSON.parse(decodeURIComponent(sandboxRunBtn.getAttribute('data-api-config')));
    const startTime = Date.now();

    try {
      const res = await fetch('http://localhost:5000/api/v1/apis/test-run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fixedContext: api.fixedContext,
          variablePrompt: api.variablePrompt,
          input: text
        })
      });
      const data = await res.json();
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);
      const rawText = data.output || 'No output returned';
      const isError = rawText.startsWith('Error:');
      const outText = formatOutput(rawText);
      output.innerHTML = `
        <div class="output-label">${isError ? 'Error' : 'Output'}</div>
        <div class="output-content${!isError && isJson(rawText) ? ' json' : ''}">${escapeHtml(outText)}</div>
        <div class="output-meta">
          <span class="${isError ? 'output-status-err' : 'output-status-ok'}">● ${isError ? 'Failed' : 'Success'}</span>
          <span>${elapsed}s</span>
          <span>${data.model || 'N/A'}</span>
        </div>`;
    } catch (err) {
      output.innerHTML = '<div class="output-label">Error</div><div class="output-content output-error">Failed to reach server.</div>';
    }

    sandboxRunBtn.classList.remove('loading');
    sandboxRunBtn.disabled = false;
    return;
  }

  const sandboxClearBtn = e.target.closest('.sandbox-clear-btn');
  if (sandboxClearBtn) {
    const console = sandboxClearBtn.closest('.sandbox-console');
    const out = console.querySelector('.sandbox-output');
    const inp = console.querySelector('.sandbox-input');
    if (out) {
      out.className = 'sandbox-output';
      out.innerHTML = '';
    }
    if (inp) {
      inp.value = '';
      inp.focus();
    }
    return;
  }
});

// --- Tab Navigation ---
document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => showTab(btn.dataset.tab));
});

// --- Tier Toggle ---
document.getElementById('tier-free-btn').addEventListener('click', () => {
  chrome.storage.local.set({ userTier: 'trial', apisGenerated: 0 }, () => {
    applyTierTheme();
    loadWalletInfo();
    loadMyCustomApis();
  });
});

document.getElementById('tier-paid-btn').addEventListener('click', () => {
  chrome.storage.local.set({ userTier: 'premium' }, () => {
    applyTierTheme();
    loadWalletInfo();
    loadMyCustomApis();
  });
});

// --- Top Up ---
document.getElementById('topup-btn').addEventListener('click', () => {
  const txnId = document.getElementById('topup-txnid').value.trim();
  const status = document.getElementById('topup-status');
  if (!txnId || txnId.length < 8) {
    status.textContent = 'Please enter a valid transaction ID (min 8 characters).';
    status.className = 'error';
    return;
  }
  chrome.storage.local.get(['idToken', 'localId'], (result) => {
    status.textContent = 'Verifying...';
    status.className = '';
    fetch('http://localhost:5000/api/v1/wallet/add', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${result.idToken || ''}`,
        'X-User-Id': result.localId || ''
      },
      body: JSON.stringify({ txnId })
    }).then(r => r.json()).then(data => {
      if (data.error) {
        status.textContent = data.error;
        status.className = 'error';
        return;
      }
      status.textContent = `Success! ${data.message}`;
      status.className = 'success';
      document.getElementById('topup-txnid').value = '';
      loadWalletInfo();
    }).catch(() => {
      status.textContent = 'Failed to reach server.';
      status.className = 'error';
    });
  });
});

function loadMarketplaceApis() {
  const marketFeed = document.getElementById('public-market-feed');
  marketFeed.innerHTML = '<p style="color:#a4b0be; text-align:center; margin-top:20px;">Loading marketplace...</p>';

  chrome.storage.local.get(['idToken', 'localId'], (result) => {
    let balance = 0;
    let ownedIds = [];

    const fetchWallet = fetch('http://localhost:5000/api/v1/wallet', {
      headers: {
        'Authorization': `Bearer ${result.idToken || ''}`,
        'X-User-Id': result.localId || ''
      }
    }).then(r => r.json()).then(d => {
      balance = d.wallet ? (d.wallet.tokens || 0) : 0;
    }).catch(() => {});

    const fetchOwned = new Promise(resolve => {
      getOwnedApiIds(ids => { ownedIds = ids; resolve(); });
    });

    Promise.all([fetchWallet, fetchOwned]).then(() => {
      fetch('http://localhost:5000/api/v1/marketplace')
        .then(res => res.json())
        .then(data => {
          marketFeed.innerHTML = '';
          const apis = data.data || [];
          if (apis.length === 0) {
            marketFeed.innerHTML = '<p style="color:#a4b0be; text-align:center; margin-top:20px;">No public APIs listed yet.</p>';
            return;
          }
          apis.forEach(api => {
            const isOwn = api.ownerId === result.localId;
            const isOwned = ownedIds.includes(api.id);
            const price = parseInt(api.price) || 0;
            const canAfford = balance >= price;
            const card = document.createElement('div');
            card.className = 'marketplace-card';
            card.dataset.apiId = api.id;
            const freeTestKey = `freeTest_${result.localId}_${api.id}`;
            const freeTestsDone = parseInt(localStorage.getItem(freeTestKey) || '0');
            const freeTestsLeft = Math.max(0, 2 - freeTestsDone);
            card.innerHTML = `
              <div class="market-card-header">
                <h4>${escapeHtml(api.name)}</h4>
                <span class="market-price-badge">${price} tokens</span>
              </div>
              <div class="market-owner">Owner: ${api.ownerId ? api.ownerId.substring(0, 8) + '...' : 'Unknown'}</div>
              <div class="market-rules">"${escapeHtml(api.fixedContext.substring(0, 100))}${api.fixedContext.length > 100 ? '...' : ''}"</div>
              ${!isOwn ? `
              <div class="market-balance">Your balance: <strong>${balance}</strong> tokens</div>
              <div class="market-free-tests">Free tests left: ${freeTestsLeft}/2</div>
              <div class="market-actions">
                <div class="sandbox-console" style="margin:0; padding:8px; background:#0d1117;">
                  <div class="sandbox-input-row" style="display:flex; gap:4px;">
                    <input type="text" class="market-sandbox-input" placeholder="Test input..." style="flex:1; padding:6px 8px; border-radius:4px; border:1px solid var(--border); background:var(--bg-secondary); color:var(--text-primary); font-size:11px; outline:none;">
                    <button class="market-sandbox-run-btn" data-api-id="${api.id}" style="padding:6px 10px; border-radius:4px; border:none; background:var(--accent); color:white; font-size:10px; font-weight:700; cursor:pointer;">Test</button>
                  </div>
                  <div class="market-sandbox-output" style="margin-top:6px; display:none;"></div>
                </div>
                ${isOwned
                  ? '<button class="market-buy-btn owned" disabled>Owned</button>'
                  : `<button class="market-buy-btn ${canAfford ? '' : 'insufficient'}" data-api-id="${api.id}" data-price="${price}">${canAfford ? `Buy (${price})` : `Need ${price - balance} more`}</button>`
                }
              </div>
              <div class="market-confirm-panel" style="display:none; margin-top:8px; padding:12px; background:#1a1a20; border:1px solid var(--accent); border-radius:8px;">
                <div style="font-size:12px; color:var(--text-secondary); margin-bottom:8px; line-height:1.6;">
                  <div style="display:flex; justify-content:space-between; margin-bottom:4px;">
                    <span>API:</span>
                    <strong style="color:var(--text-primary);">${escapeHtml(api.name)}</strong>
                  </div>
                  <div style="display:flex; justify-content:space-between; margin-bottom:4px;">
                    <span>Price:</span>
                    <strong style="color:var(--accent);">${price} tokens</strong>
                  </div>
                  <div style="display:flex; justify-content:space-between;">
                    <span>Your balance:</span>
                    <strong style="color:${canAfford ? 'var(--success)' : 'var(--danger)'};">${balance} tokens</strong>
                  </div>
                  ${!canAfford ? '<div style="color:var(--danger); font-size:11px; margin-top:6px; text-align:center;">Insufficient tokens. Top up your wallet first.</div>' : ''}
                </div>
                <div style="display:flex; gap:8px;">
                  <button class="confirm-cancel-btn" style="flex:1; padding:8px; border-radius:6px; border:1px solid var(--border); background:transparent; color:var(--text-secondary); font-size:12px; font-weight:600; cursor:pointer;">Cancel</button>
                  <button class="confirm-buy-btn" ${canAfford ? '' : 'disabled'} data-api-id="${api.id}" data-price="${price}" style="flex:1; padding:8px; border-radius:6px; border:none; ${canAfford ? 'background:linear-gradient(135deg,#059669,#10b981); color:white; cursor:pointer;' : 'background:#374151; color:#6b7280; cursor:not-allowed;'} font-size:12px; font-weight:700;">${canAfford ? 'Confirm Purchase' : 'Insufficient Tokens'}</button>
                </div>
                <div class="confirm-status" style="font-size:11px; margin-top:6px; min-height:0;"></div>
              </div>
              <div class="market-status"></div>` : '<p style="font-size:11px; color:var(--text-secondary); text-align:center;">Your own listing</p>'}
            `;
            marketFeed.appendChild(card);
          });
        })
        .catch(() => {
          marketFeed.innerHTML = '<p style="color:var(--danger); text-align:center; margin-top:20px;">Failed to load marketplace. Is the server running?</p>';
        });
    });
  });
}

function loadNotifications() {
  chrome.storage.local.get(['idToken', 'localId'], (result) => {
    if (!result.localId) return;
    fetch('http://localhost:5000/api/v1/notifications', {
      headers: {
        'Authorization': `Bearer ${result.idToken || ''}`,
        'X-User-Id': result.localId || ''
      }
    })
      .then(r => r.json())
      .then(data => {
        const list = data.notifications || [];
        const unread = list.filter(n => !n.read).length;
        const badge = document.getElementById('notif-badge');
        if (unread > 0) {
          badge.style.display = 'flex';
          badge.textContent = unread;
        } else {
          badge.style.display = 'none';
        }
        const notifList = document.getElementById('notif-list');
        notifList.innerHTML = '';
        if (list.length === 0) {
          notifList.innerHTML = '<div class="notif-empty">No notifications yet</div>';
          return;
        }
        list.forEach(n => {
          const item = document.createElement('div');
          item.className = 'notif-item' + (n.read ? '' : ' unread');
          item.dataset.notifId = n.id;
          const time = new Date(n.timestamp).toLocaleString();
          item.innerHTML = `
            <div class="notif-msg">${escapeHtml(n.message)}</div>
            <div class="notif-time">${time}</div>
          `;
          notifList.appendChild(item);
        });
      })
      .catch(() => {});
  });
}

function toggleNotifications() {
  const panel = document.getElementById('notification-panel');
  panel.classList.toggle('hidden');
  if (!panel.classList.contains('hidden')) {
    loadNotifications();
  }
}

function markNotificationsRead(ids) {
  chrome.storage.local.get(['idToken', 'localId'], (result) => {
    fetch('http://localhost:5000/api/v1/notifications/read', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${result.idToken || ''}`,
        'X-User-Id': result.localId || ''
      },
      body: JSON.stringify(ids ? { ids } : {})
    }).then(() => {
      loadNotifications();
      const badge = document.getElementById('notif-badge');
      badge.style.display = 'none';
    }).catch(() => {});
  });
}

document.addEventListener('click', (e) => {
  const notifBtn = e.target.closest('#notification-btn');
  if (notifBtn) {
    toggleNotifications();
    return;
  }

  const closePanel = e.target.closest('#notification-panel');
  if (!closePanel && !e.target.closest('#notification-btn')) {
    const panel = document.getElementById('notification-panel');
    if (!panel.classList.contains('hidden')) {
      panel.classList.add('hidden');
    }
  }

  const notifMarkRead = e.target.closest('#notif-mark-read-btn');
  if (notifMarkRead) {
    markNotificationsRead();
    return;
  }

  const notifItem = e.target.closest('.notif-item');
  if (notifItem) {
    const id = notifItem.dataset.notifId;
    if (id) markNotificationsRead([id]);
    return;
  }

  const marketRunBtn = e.target.closest('.market-sandbox-run-btn');
  if (marketRunBtn) {
    const card = marketRunBtn.closest('.marketplace-card');
    const input = card.querySelector('.market-sandbox-input');
    const output = card.querySelector('.market-sandbox-output');
    const apiId = marketRunBtn.getAttribute('data-api-id');
    const text = input.value.trim();
    if (!text) { input.focus(); return; }

    chrome.storage.local.get(['localId'], (result) => {
      const freeTestKey = `freeTest_${result.localId}_${apiId}`;
      const freeTestsDone = parseInt(localStorage.getItem(freeTestKey) || '0');
      if (freeTestsDone >= 2) {
        output.style.display = 'block';
        output.innerHTML = '<div class="output-label" style="color:var(--danger);font-size:11px;">Free tests exhausted. Buy this API to continue.</div>';
        return;
      }

      marketRunBtn.disabled = true;
      output.style.display = 'block';
      output.innerHTML = '<div class="output-label" style="font-size:11px;">Executing...</div>';

      const startTime = Date.now();
      fetch(`http://localhost:5000/api/v1/execute/${apiId}?text=${encodeURIComponent(text)}`)
        .then(res => res.json())
        .then(data => {
          const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);
          localStorage.setItem(freeTestKey, freeTestsDone + 1);
          const rawText = data.output || 'No output returned';
          const isError = rawText.startsWith('Error:');
          const outText = formatOutput(rawText);
          output.innerHTML = `
            <div class="output-label" style="font-size:11px;">${isError ? 'Error' : 'Output'}</div>
            <div class="output-content${!isError && isJson(rawText) ? ' json' : ''}" style="font-size:11px;">${escapeHtml(outText)}</div>
            <div class="output-meta" style="font-size:10px;">
              <span style="color:${isError ? 'var(--danger)' : 'var(--success)'};">● ${isError ? 'Failed' : 'Success'}</span>
              <span>${elapsed}s</span>
            </div>
          `;
          const freeLabel = card.querySelector('.market-free-tests');
          if (freeLabel) freeLabel.textContent = `Free tests left: ${Math.max(0, 1 - freeTestsDone + 1)}/2`;
        })
        .catch(() => {
          output.innerHTML = '<div class="output-label" style="color:var(--danger);font-size:11px;">Failed to reach server.</div>';
        })
        .finally(() => {
          marketRunBtn.disabled = false;
        });
    });
    return;
  }

  const buyBtn = e.target.closest('.market-buy-btn');
  if (buyBtn) {
    if (buyBtn.disabled) return;
    const card = buyBtn.closest('.marketplace-card');
    const panel = card.querySelector('.market-confirm-panel');
    const status = card.querySelector('.market-status');
    if (panel) {
      panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
      status.textContent = '';
      status.className = 'market-status';
      if (panel.style.display === 'block') {
        panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }
    return;
  }

  const confirmBuyBtn = e.target.closest('.confirm-buy-btn');
  if (confirmBuyBtn) {
    if (confirmBuyBtn.disabled) return;
    const card = confirmBuyBtn.closest('.marketplace-card');
    const panel = confirmBuyBtn.closest('.market-confirm-panel');
    const status = card.querySelector('.market-status');
    const apiId = confirmBuyBtn.getAttribute('data-api-id');
    const price = parseInt(confirmBuyBtn.getAttribute('data-price')) || 0;

    confirmBuyBtn.disabled = true;
    confirmBuyBtn.textContent = 'Processing...';

    chrome.storage.local.get(['idToken', 'localId'], (result) => {
      fetch('http://localhost:5000/api/v1/marketplace/buy', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${result.idToken || ''}`,
          'X-User-Id': result.localId || ''
        },
        body: JSON.stringify({ apiId })
      })
        .then(res => res.json())
        .then(data => {
          if (data.error) {
            confirmBuyBtn.disabled = false;
            confirmBuyBtn.textContent = 'Confirm Purchase';
            const cs = panel.querySelector('.confirm-status');
            cs.className = 'confirm-status';
            cs.textContent = data.error;
            cs.style.color = 'var(--danger)';
            return;
          }
          panel.style.display = 'none';
          status.className = 'market-status success';
          status.textContent = `Purchased! "${data.api?.name || apiId}" added to your wallet.`;
          const oldBtn = card.querySelector('.market-buy-btn');
          if (oldBtn) {
            oldBtn.textContent = 'Owned';
            oldBtn.className = 'market-buy-btn owned';
            oldBtn.disabled = true;
          }
          addOwnedApiId(apiId);
          loadWalletInfo();
          loadNotifications();
        })
        .catch(() => {
          confirmBuyBtn.disabled = false;
          confirmBuyBtn.textContent = 'Confirm Purchase';
          const cs = panel.querySelector('.confirm-status');
          cs.className = 'confirm-status';
          cs.textContent = 'Failed to reach server.';
          cs.style.color = 'var(--danger)';
        });
    });
    return;
  }

  const cancelBuyBtn = e.target.closest('.confirm-cancel-btn');
  if (cancelBuyBtn) {
    const panel = cancelBuyBtn.closest('.market-confirm-panel');
    if (panel) panel.style.display = 'none';
    return;
  }

  const runBtn = e.target.closest('.sandbox-run-btn');
  if (runBtn) {
    if (runBtn.hasAttribute('data-api-config')) return;
    const card = runBtn.closest('.custom-api-card');
    if (!card) return;
    const input = card.querySelector('.sandbox-input');
    const output = card.querySelector('.sandbox-output');
    const apiId = runBtn.getAttribute('data-id');
    const text = input.value.trim();
    if (!text) { input.focus(); return; }

    runBtn.classList.add('loading');
    runBtn.disabled = true;
    output.className = 'sandbox-output show';
    output.innerHTML = '<div class="output-label">Executing...</div>';

    const startTime = Date.now();
    fetch(`http://localhost:5000/api/v1/execute/${apiId}?text=${encodeURIComponent(text)}`)
      .then(res => res.json())
      .then(data => {
        const elapsed = ((Date.now() - startTime) / 1000).toFixed(2);
        const rawText = data.output || 'No output returned';
        const isError = rawText.startsWith('Error:');
        const outText = formatOutput(rawText);
        output.innerHTML = `
          <div class="output-label">${isError ? 'Error' : 'Output'}</div>
          <div class="output-content${!isError && isJson(rawText) ? ' json' : ''}">${escapeHtml(outText)}</div>
          <div class="output-meta">
            <span class="${isError ? 'output-status-err' : 'output-status-ok'}">● ${isError ? 'Failed' : 'Success'}</span>
            <span>${elapsed}s</span>
            <span>${data.modelUsed || 'N/A'}</span>
          </div>
        `;
      })
      .catch(() => {
        output.innerHTML = `
          <div class="output-label">Error</div>
          <div class="output-content output-error">Failed to reach server. Is the backend running?</div>
        `;
      })
      .finally(() => {
        runBtn.classList.remove('loading');
        runBtn.disabled = false;
      });
    return;
  }

});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const input = e.target.closest('.sandbox-input');
    if (input) {
      const card = input.closest('.custom-api-card');
      const runBtn = card.querySelector('.sandbox-run-btn');
      if (runBtn && !runBtn.disabled) runBtn.click();
    }
  }
});

if (window.location.search.includes('mode=tab')) {
  document.body.classList.add('tab-mode');
}

chrome.storage.local.get(['idToken', 'localId', 'userTier'], (result) => {
  if (result.idToken && result.localId) {
    if (!result.userTier) {
      chrome.storage.local.set({ userTier: 'trial', apisGenerated: 0 }, () => {
        showBuilder();
        loadChatState();
      });
    } else {
      showBuilder();
      loadChatState();
    }
  }
});
