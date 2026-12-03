'use strict';
// The screens: the five tabs, the asset screen, adding an asset, reordering, the change log, an article,
// and the choice of assets for a home-screen widget.
(function (EMA) {
  const host = EMA.host, C = EMA.core, S = EMA.store, K = EMA.check, U = EMA.ui, M = EMA.model, h = U.h;
  const V = {};
  const go = route => EMA.go(route);
  const st = { tab: 0, detail: {}, charts: {}, add: null, typedUrl: null, news: null, article: null, widget: null };
  V.state = st;
  const two = n => String(n).padStart(2, '0');

  // --- watchlist: hold a card and drag it to reorder, or onto another watchlist to move it; pull down to check prices ---
  let lifted = false, dragEndedAt = 0;

  function attachDrag(body, wrap, tabs) {
    let timer = 0, card = null, startX = 0, startY = 0, baseTop = 0, bar = null, over = null, lastY = 0;
    // While a card is held, the other watchlists appear at the bottom as places to drop it.
    const showBar = () => {
      const others = M.lists.filter(l => l.id !== M.listId);
      if (!others.length) return;
      const g = M.allGroups().find(x => x.symbol === card.dataset.symbol);
      bar = h('div', { class: 'dropbar' }, h('div', { class: 't-label-m muted one-line' }, `Drop here to move ${g ? g.name : 'it'} to`),
        h('div', { class: 'droptargets' }, others.map(l => h('div', { class: 'drop', 'data-list': l.id }, U.icon('move', 18), h('span', { class: 'one-line' }, l.name)))));
      wrap.appendChild(bar);
    };
    // The other watchlists' tabs at the top are places to drop it too.
    const targetAt = (x, y) => bar ? Array.from(bar.querySelectorAll('.drop')).concat(Array.from(tabs.querySelectorAll('[data-list]'))).find(el => {
      const r = el.getBoundingClientRect();
      return x >= r.left - 4 && x <= r.right + 4 && y >= r.top - 12 && y <= r.bottom + 12;
    }) || null : null;
    const cards = () => Array.from(body.querySelectorAll('[data-symbol]'));
    const cancel = () => {
      clearTimeout(timer);
      timer = 0;
    };
    body.addEventListener('touchstart', e => {
      cancel();
      const c = e.touches.length === 1 ? e.target.closest('[data-symbol]') : null;
      if (!c) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      timer = setTimeout(() => {
        timer = 0;
        card = c;
        lifted = true;
        baseTop = c.getBoundingClientRect().top;
        c.classList.add('lifted');
        c.style.transform = 'scale(1.02)';
        host.haptic();
        showBar();
        if (bar) body.classList.add('dragging');
        lastY = startY;
        requestAnimationFrame(edge);
      }, 450);
    }, { passive: true });
    body.addEventListener('touchmove', e => {
      const t = e.touches[0];
      if (!lifted) {
        if (timer && Math.hypot(t.clientX - startX, t.clientY - startY) > 10) cancel();
        return;
      }
      if (e.cancelable) e.preventDefault(); // keeps the list from scrolling while a card is held
      const target = targetAt(t.clientX, t.clientY);
      if (target !== over) {
        if (over) over.classList.remove('over');
        if (target) {
          target.classList.add('over');
          host.haptic();
        }
        over = target;
        card.classList.toggle('dropping', !!target);
      }
      lastY = t.clientY;
      if (!target) place(t.clientY); // over a watchlist the cards stay where they are
    }, { passive: false });
    /** Puts the held card under the finger, and the other cards around it. */
    function place(y) {
      const want = baseTop + (y - startY);
      const middle = want + card.offsetHeight / 2;
      const list = cards();
      const i = list.indexOf(card);
      const half = el => {
        const r = el.getBoundingClientRect();
        return r.top + r.height / 2;
      };
      if (list[i + 1] && middle > half(list[i + 1])) list[i + 1].after(card);
      else if (list[i - 1] && middle < half(list[i - 1])) list[i - 1].before(card);
      card.style.transform = '';
      card.style.transform = `translateY(${want - card.getBoundingClientRect().top}px) scale(1.02)`;
    }
    // Holding the card near the top or bottom edge scrolls the list, faster the closer to the edge.
    function edge() {
      if (!lifted || !card) return;
      if (!over) {
        const r = body.getBoundingClientRect();
        const top = r.top, bottom = bar ? bar.getBoundingClientRect().top : r.bottom, zone = 80;
        const by = lastY < top + zone ? -Math.ceil(16 * (top + zone - lastY) / zone)
          : lastY > bottom - zone ? Math.ceil(16 * (lastY - bottom + zone) / zone) : 0;
        if (by) {
          const before = body.scrollTop;
          body.scrollTop = before + Math.max(-24, Math.min(24, by));
          if (body.scrollTop !== before) place(lastY);
        }
      }
      requestAnimationFrame(edge);
    }
    const end = () => {
      cancel();
      if (!lifted) return;
      lifted = false;
      const symbol = card.dataset.symbol, name = (M.allGroups().find(g => g.symbol === symbol) || { name: symbol }).name;
      card.classList.remove('lifted', 'dropping');
      card.style.transform = '';
      card = null;
      dragEndedAt = Date.now(); // letting go after a hold must not also count as a tap on the card
      const to = over && M.lists.find(l => l.id === over.dataset.list);
      over = null;
      if (bar) bar.remove();
      bar = null;
      body.classList.remove('dragging');
      if (to) {
        M.moveTo(symbol, to.id);
        return U.toast(`Moved ${name} to ${to.name}.`);
      }
      const order = cards().map(c => c.dataset.symbol);
      if (order.join('\n') !== M.groups().map(g => g.symbol).join('\n')) M.setOrder(order);
    };
    body.addEventListener('touchend', end);
    body.addEventListener('touchcancel', end);
  }

  function attachPull(body, wrap, onRefresh) {
    const mark = h('div', { class: 'pull' }, U.icon('refresh', 20));
    wrap.appendChild(mark);
    let y0 = null, dy = 0;
    body.addEventListener('touchstart', e => {
      y0 = body.scrollTop <= 0 && e.touches.length === 1 ? e.touches[0].clientY : null;
      dy = 0;
    }, { passive: true });
    body.addEventListener('touchmove', e => {
      if (y0 == null || lifted) return;
      dy = e.touches[0].clientY - y0;
      const show = dy > 12 && body.scrollTop <= 0;
      mark.style.display = show ? 'flex' : 'none';
      if (show) {
        mark.style.transform = `translateY(${Math.min(dy * 0.4, 72)}px) rotate(${dy * 2}deg)`;
        mark.style.opacity = String(Math.min(1, dy / 130));
      }
    }, { passive: true });
    const end = () => {
      mark.style.display = 'none';
      if (y0 != null && dy > 130 && !lifted && body.scrollTop <= 0) onRefresh();
      y0 = null;
    };
    body.addEventListener('touchend', end);
    body.addEventListener('touchcancel', end);
  }

  function assetCard(g) {
    const bars = M.barsOf(g.symbol);
    const quote = C.quoteOf(bars);
    const live = g.items.map(a => [a, M.entryOf(a)]);
    const recent = bars ? bars.closes.slice(-60) : [];
    const kids = [h('div', { class: 'hrow' },
      h('div', { class: 'grow' }, h('div', { class: 't-title-m one-line' }, g.name), h('div', { class: 't-body-s muted' }, g.symbol)),
      quote && recent.length >= 2 ? U.spark(recent, recent[recent.length - 1] >= recent[0]) : null,
      quote ? h('div', { class: 'right' }, h('div', { class: 't-title-m' }, C.money(quote.price)),
        quote.change != null ? h('div', { class: 't-label-m ' + (quote.change >= 0 ? 'up' : 'down') }, C.signed(quote.change)) : null) : null)];

    if (live.every(x => !x[1])) {
      kids.push(h('div', { class: 't-body-s muted mt12' }, M.checking ? 'Loading prices…' : 'No data yet. Pull down to refresh.'));
    } else if (live.some(x => x[1] && x[1].state === 'waiting')) {
      kids.push(h('div', { class: 'mt12' }, U.pill('Not trading yet')),
        h('div', { class: 't-body-s muted mt8' }, "You'll get an alert on its first trading day."));
    } else {
      const pills = [];
      if (live.length <= 3) {
        for (const [a, e] of live) {
          // An RSI alert shows the RSI itself in place of its two levels.
          const name = C.assetLabel(a);
          const label = a.kind === 'rsi' && e && e.emaFast != null ? name.slice(0, name.indexOf('RSI')) + 'RSI ' + e.emaFast.toFixed(0) : name;
          if (e && e.state === 'above') pills.push(U.pill('↑ ' + label, C.tone(a, true)));
          else if (e && e.state === 'below') pills.push(U.pill('↓ ' + label, C.tone(a, false)));
          else pills.push(U.pill(label));
        }
      } else {
        // Too many to name each one: count them, the asset screen has the detail.
        const count = f => live.filter(x => f(x[1])).length;
        const ups = count(e => e && e.state === 'above'), downs = count(e => e && e.state === 'below'), rest = count(e => !e || e.state === 'warming');
        if (ups > 0) pills.push(U.pill(`↑ ${ups} above`, 'up'));
        if (downs > 0) pills.push(U.pill(`↓ ${downs} below`, 'down'));
        if (rest > 0) pills.push(U.pill(`${rest} collecting data`));
      }
      if (live.some(x => x[1] && x[1].near)) pills.push(U.pill('Closing in', 'strong'));
      kids.push(h('div', { class: 'wrapflow mt12' }, pills));
      const dated = live.filter(x => x[1] && x[1].crossDate).sort((p, q) => (p[1].crossDate < q[1].crossDate ? 1 : -1));
      if (dated.length) {
        const [a, e] = dated[0];
        const fresh = C.daysSince(e.crossDate) <= 7;
        kids.push(h('div', { class: 'hrow gap8 mt10' }, fresh ? U.pill('NEW', 'new') : null,
          h('div', { class: 't-body-s grow' + (fresh ? '' : ' muted') }, `${C.crossText(a, e.crossUp)} · ${C.barDate(e.crossDate, a.tf, false)} · ${C.ago(e.crossDate)}`)));
      }
    }
    if (g.items.some(a => M.entries[a.id] && M.entries[a.id].error)) {
      kids.push(h('div', { class: 't-body-s err mt8' }, "Couldn't update this one. Showing the last saved result."));
    }
    return h('div', { class: 'card', role: 'button', 'data-symbol': g.symbol, onclick: () => { if (Date.now() - dragEndedAt > 400) go('d:' + g.symbol); } }, kids);
  }

  function watchlist(wrap) {
    const groups = M.groups();
    const kids = [];
    if (!M.allowed) {
      kids.push(h('div', { class: 'card note hrow', style: 'padding:8px 8px 8px 16px' },
        h('div', { class: 't-body-m grow' }, "Notifications are off, so alerts can't reach you."),
        U.btn('Turn on', () => M.askNotifications(true), 'text')));
    }
    if (M.staleHours != null) {
      const span = M.staleHours >= 48 ? `${Math.floor(M.staleHours / 24)} days` : `${M.staleHours} hours`;
      kids.push(h('div', { class: 'card warn', style: 'padding:12px 8px 4px 16px' },
        h('div', { class: 't-body-m' }, `No price check ran for ${span} before you opened the app. ` +
          'The phone may be stopping background checks, so alerts can arrive late. Setting battery use to Unrestricted usually fixes it.'),
        h('div', { class: 'hrow end' }, U.btn('Dismiss', M.dismissStale, 'text'), U.btn('Battery settings', () => host.open('battery'), 'text'))));
    }
    // The watchlists' tabs stay at the top, above the scrolling cards.
    const tabs = h('div', { class: 'listbar scroller' }, M.lists.map(l => {
      const chip = U.chip(`${l.name} · ${l.symbols.length}`, l.id === M.listId, () => M.switchList(l.id), l.id === M.listId ? 'check' : null);
      if (l.id !== M.listId) chip.dataset.list = l.id;
      return chip;
    }), U.chip('New list', false, () => listNameDialog(null), 'add'));
    wrap.appendChild(tabs);
    if (!groups.length) {
      kids.push(M.lists.length > 1 || M.assets.length
        ? U.empty(`${M.list().name} is empty`, 'Add an asset here, or move one from another watchlist: open the asset and tap the arrows at the top.', U.btn('Add asset', () => go('add')))
        : U.empty('Your watchlist is empty', 'Add an asset to get an alert when its moving averages cross.', U.btn('Add asset', () => go('add'))));
    }
    for (const g of groups) kids.push(assetCard(g));
    if (groups.length > 1 || (groups.length && M.lists.length > 1)) {
      kids.push(h('div', { class: 't-body-s muted center' }, M.lists.length > 1 ? 'Hold a card and drag it to reorder, or onto another watchlist to move it.' : 'Hold a card and drag it to reorder.'));
    }
    const body = h('div', { class: 'body list fabbed', 'data-keep': 'watch:' + M.listId }, kids);
    attachDrag(body, wrap, tabs);
    attachPull(body, wrap, () => M.refresh(false));
    return body;
  }

  // --- alerts ---
  const alertRow = (up, tone, title, sub, tag, onClick) => h('div', { class: 'card tight hrow', role: onClick ? 'button' : null, onclick: onClick },
    h('div', { class: 'dot ' + tone }, up ? '↑' : '↓'),
    h('div', { class: 'grow', style: 'margin-left:12px' }, h('div', { class: 't-body-l' }, title), h('div', { class: 't-body-s muted' }, sub)),
    tag ? h('div', { style: 'margin-left:8px' }, U.pill(tag)) : null);

  function alerts() {
    const recent = M.recentCrossings(30);
    // Notifications whose crossing is no longer in the 30-day list.
    const older = M.history.filter(p => !recent.some(r => r.asset.symbol === p.symbol && r.date === p.date));
    if (!recent.length && !older.length) {
      return h('div', { class: 'body' }, U.empty('No crossings in the last 30 days', 'When one happens on any of your watchlists you get a notification, and it is listed here.'));
    }
    const kids = [h('div', { class: 'listhead' }, 'Last 30 days')];
    if (!recent.length) kids.push(h('div', { class: 't-body-m muted' }, 'No crossings on your watchlists in the last 30 days.'));
    for (const r of recent) {
      kids.push(alertRow(r.up, C.tone(r.asset, r.up), `${r.asset.name}: ${C.crossText(r.asset, r.up)}`,
        `${C.barDate(r.date, r.asset.tf)} · ${C.ago(r.date)} · at ${C.money(r.close)} ${r.currency}`.trim(),
        r.notified ? 'Notified' : null, () => go('d:' + r.asset.symbol)));
    }
    if (older.length) {
      kids.push(h('div', { class: 'listhead' }, 'Earlier notifications'));
      for (const p of older) {
        // A saved notification keeps its words, not its alert: an RSI one is known by its title.
        const tone = C.tone(/: RSI (rose above|fell below) /.test(p.title || '') ? { kind: 'rsi' } : null, p.up);
        kids.push(alertRow(p.up, tone, p.title, `${C.niceDate(p.date, true)} · ${C.ago(p.date)}`, null, p.symbol && M.has(p.symbol) ? () => go('d:' + p.symbol) : null));
      }
    }
    return h('div', { class: 'body list tight', 'data-keep': 'alerts' }, kids);
  }

  // --- articles ---
  function articles() {
    const list = M.articles();
    if (!list) {
      M.loadArticles().then(EMA.draw);
      return h('div', { class: 'body' });
    }
    if (!list.length) {
      return h('div', { class: 'body' }, U.empty('Nothing to read yet', 'Articles on what the price history shows will appear here. They arrive with an update.'));
    }
    return h('div', { class: 'body list', 'data-keep': 'articles' },
      list.map(a => {
        const label = [a.number ? 'No. ' + a.number : '', a.date ? C.niceDate(a.date, true) : ''].filter(Boolean).join('  ·  ');
        return h('div', { class: 'card', role: 'button', onclick: () => go('a:' + a.name) },
          label ? h('div', { class: 't-label-m muted', style: 'margin-bottom:4px' }, label) : null,
          h('div', { class: 't-title-l' }, a.title),
          h('div', { class: 't-body-m muted mt6', style: 'display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden' }, a.lead));
      }),
      h('div', { class: 't-body-s muted' }, 'Articles describe what happened in past prices. They are not advice to buy or sell.'));
  }

  // --- settings ---
  const settingsCard = (title, body, ...kids) => U.card(null, h('div', { class: 't-title-m' }, title), h('div', { class: 't-body-m muted mt4 pre' }, body), ...kids);

  function updatesCard() {
    const s = M.settings, u = M.update;
    const typed = st.typedUrl != null ? st.typedUrl : s.updateUrl;
    const same = text => text.trim().replace(/\/+$/, '') === s.updateUrl;
    const save = U.btn('Save', () => {
      const text = st.typedUrl != null ? st.typedUrl : s.updateUrl;
      st.typedUrl = null;
      M.chooseUpdateUrl(text);
    }, 'outline', same(typed));
    const kids = [
      h('label', { class: 'field mt12' }, h('span', null, 'Server address'),
        h('input', {
          id: 'updateUrl', type: 'url', value: typed, placeholder: 'https://…', autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false',
          oninput: e => {
            st.typedUrl = e.target.value;
            save.disabled = same(st.typedUrl);
          }
        })),
      h('div', { class: 'hrow gap mt8' }, save, U.btn(M.updating ? 'Working…' : 'Check now', () => M.checkUpdates(false), 'outline', !s.updateUrl || M.updating))
    ];
    if (s.updateUrl) {
      kids.push(h('div', { class: 't-body-s muted mt8' }, u.checked ? `Last checked ${C.stamp(u.checked)}.` : 'Not checked yet.'));
    }
    if (u.status === 'bad') {
      kids.push(h('div', { class: 't-body-m mt12' }, 'The newest update on the server did not start on this phone, so the app stays on the version that works. Retry update deletes it, downloads it again and tries it once more.'),
        h('div', { class: 'mt8' }, U.btn(M.updating ? 'Working…' : 'Retry update', () => M.checkUpdates(false, true), 'outline', M.updating)));
    }
    if (u.status === 'engine') {
      kids.push(h('div', { class: 't-body-m mt12' }, 'The newest update on the server needs a newer engine than this one. Install the new engine to get it.'));
    }
    if (u.engine) {
      kids.push(h('div', { class: 't-title-s mt12' }, `Engine ${u.engine.versionName} is available`),
        h('div', { class: 'mt8' }, U.btn('Download and install', M.installEngine, '', M.updating)),
        h('div', { class: 't-body-s muted mt6' }, 'Android asks you to confirm. The first time, it also asks you to allow this app to install updates.'));
    }
    return settingsCard('Updates from a server',
      'New screens, features, fixes and articles arrive on their own, with nothing to install. Leave the address empty to switch this off.', ...kids);
  }

  function settings() {
    const s = M.settings;
    const hourRow = (label, hour, set) => h('div', { class: 'hrow' },
      h('div', { class: 't-body-m grow' }, label), U.btn('Earlier', () => set((hour + 23) % 24), 'text'),
      h('div', { class: 't-title-m' }, two(hour) + ':00'), U.btn('Later', () => set((hour + 1) % 24), 'text'));
    const cards = [
      settingsCard('Appearance', "Dark is the default. System follows the phone's own light or dark setting.",
        h('div', { class: 'mt12' }, U.seg([['dark', 'Dark'], ['light', 'Light'], ['system', 'System']], s.theme, theme => M.set({ theme }))),
        h('div', { class: 'mt12' }, U.switchRow('Price details', 'Open, high, low, volume and candles on the asset screen. Turn off for a plainer screen.', s.details, details => M.set({ details })))),
      settingsCard('Notifications', M.allowed ? 'On. You get a notification when a crossing happens.' : "Off. Alerts can't reach you until you turn them on.",
        h('div', { class: 'mt16' }, U.switchRow('Early warnings', 'A notice before a crossing, when the two averages are close and still closing in. Daily and weekly crossings only.', s.nearOn, nearOn => M.set({ nearOn }))),
        s.nearOn ? h('div', { class: 'mt8' }, U.seg((EMA.catalog.nearSteps || [0.5, 1, 2]).map(p => [p, `Within ${p}%`]), s.nearPct, nearPct => M.set({ nearPct }))) : null,
        h('div', { class: 'mt12' }, U.switchRow('Quiet hours', 'Notifications are held during these hours and delivered when they end. Nothing is lost.', s.quietOn, quietOn => M.set({ quietOn }))),
        s.quietOn ? [hourRow('From', s.quietFrom, quietFrom => M.set({ quietFrom })), hourRow('Until', s.quietTo, quietTo => M.set({ quietTo }))] : null,
        h('div', { class: 'mt8' }, M.allowed
          ? U.btn('Send test notification', () => host.notify({ title: 'Test alert', body: 'Notifications from EMA Crossing are working on this phone.', route: 'home' }), 'outline')
          : U.btn('Turn on notifications', () => M.askNotifications(true)))),
      settingsCard('Background checks',
        'Prices are checked about every 3 hours while the phone is online (every hour if you watch an hourly crossing), ' +
        `and again about ten minutes after each market closes. ${C.checkedText(M.lastChecked)}.\n\n` +
        "Some phones stop background work to save battery. If alerts arrive late, set this app's battery use to Unrestricted.",
        h('div', { class: 'mt12' }, U.btn('Open battery settings', () => host.open('battery'), 'outline'))),
      settingsCard('Backup',
        'Save your watchlist, every crossing and these settings to one file, or bring them back from it. ' +
        'Restoring replaces what is on this phone. Alert history is not included.',
        h('div', { class: 'hrow gap mt12' }, U.btn('Save backup', M.saveBackup, 'outline'), U.btn('Restore', M.restoreBackup, 'outline'))),
      updatesCard(),
      settingsCard('Home-screen widget',
        'See your watchlist without opening the app: long-press an empty spot on the home screen, choose Widgets, and pick EMA Crossing. ' +
        'There are three: the watchlist, one asset, and a one-line strip. Long-press a placed widget to resize it or to choose which assets it shows.'),
      settingsCard('About the data',
        'Prices come from Yahoo Finance and are delayed. A crossing counts only once its day, week or hour has closed.\n\n' +
        'Alerts describe what happened. They are not advice to buy or sell.'),
      h('div', null, U.btn("What's new in this version", () => go('news'), 'outline')),
      h('div', { class: 't-body-s muted', style: 'padding-left:4px;white-space:pre-line' },
        `EMA Crossing version ${EMA.pack.name || host.info.shellName} · engine ${host.info.shellName}
Pack ${EMA.pack.version} · id ${EMA.pack.id || 'none'}${EMA.pack.built ? ' · built ' + EMA.pack.built : ''}`)
    ];
    return h('div', { class: 'body list', 'data-keep': 'settings' }, cards);
  }

  // --- the watchlists: new, rename, delete, move an asset ---
  /** Names a new watchlist (`list` null) or renames one. */
  function listNameDialog(list) {
    const input = h('input', { id: 'listname', type: 'text', value: list ? list.name : '', maxlength: 30, autocomplete: 'off', placeholder: 'e.g. Thai stocks' });
    U.dialog(close => ({
      title: list ? 'Rename watchlist' : 'New watchlist',
      body: h('label', { class: 'field' }, h('span', null, 'Name'), input),
      actions: [['Cancel', close], [list ? 'Save' : 'Create', () => {
        if (!input.value.trim()) return;
        close();
        if (list) M.renameList(list.id, input.value);
        else M.newList(input.value);
      }]]
    }));
  }

  function deleteListDialog(list) {
    const only = M.onlyOn(list.id);
    const names = only.map(x => (M.allGroups().find(g => g.symbol === x) || { name: x }).name);
    U.dialog(close => ({
      title: `Delete ${list.name}?`,
      body: h('div', { class: 't-body-m muted' }, only.length
        ? `${names.join(', ')} ${only.length === 1 ? 'is' : 'are'} on no other watchlist, so you will stop getting alerts for ${only.length === 1 ? 'it' : 'them'}. ` +
          'To keep one, move it to another watchlist first.'
        : 'Every asset on it is also on another watchlist, so no alert is lost.'),
      actions: [['Keep', close], ['Delete', () => {
        close();
        M.deleteList(list.id);
        U.toast(`${list.name} deleted.`);
      }, 'danger']]
    }));
  }

  /** Moves an asset from the watchlist on screen to another one, or puts it on several. */
  function moveDialog(g) {
    U.dialog((close, redraw) => {
      const here = M.onList(g.symbol);
      const rows = M.lists.map(l => {
        const on = l.symbols.includes(g.symbol);
        const tick = h('div', { class: 'check' + (on ? ' on' : '') }, on ? U.icon('check', 16) : null);
        return h('div', { class: 'row', role: 'button', style: 'padding:10px 0', onclick: () => {
          if (on) {
            if (!M.takeOff(g.symbol, l.id)) return U.toast('Keep it on at least one watchlist, or remove the asset.');
          } else M.add(g.name, g.symbol, l.id);
          redraw();
        } }, tick, h('div', { class: 'grow' }, h('div', { class: 't-body-l one-line' }, l.name), h('div', { class: 't-body-s muted' }, `${l.symbols.length} asset${l.symbols.length === 1 ? '' : 's'}`)));
      });
      const others = M.lists.filter(l => l.id !== M.listId);
      return {
        title: `Watchlists for ${g.name}`,
        body: h('div', null,
          here && others.length ? h('div', { class: 't-body-m muted' }, `Move from ${M.list().name} to:`) : null,
          here && others.length ? h('div', { class: 'wrapflow mt8' }, others.map(l => U.chip(l.name, false, () => {
            M.moveTo(g.symbol, l.id);
            close();
            U.toast(`Moved ${g.name} to ${l.name}.`);
          }, 'move'))) : null,
          h('div', { class: 't-body-m muted' + (here && others.length ? ' mt16' : '') }, 'Or tick every watchlist it should be on:'),
          h('div', { class: 'mt4' }, rows),
          others.length ? null : U.btn('New watchlist', () => {
            close();
            listNameDialog(null);
          }, 'outline')),
        actions: [['Done', close]]
      };
    });
  }

  // --- the scan ---
  const SCAN = 2; // the Scan tab's place in the bottom bar
  V.SCAN = SCAN;
  const scanFilter = { list: '', side: '', q: '' };
  V.scanFilter = scanFilter;

  /** The name of a scan rule, as on the watchlist: "EMA 50 / 200", "Weekly RSI 30 / 70". */
  const ruleName = r => C.assetLabel(C.ruleAsset(r));

  /** When each market was last scanned, and what went wrong. */
  function scanStatus() {
    const sc = M.scan, cfg = EMA.catalog.scan || {};
    const lines = [];
    const saved = new Set(EMA.host.keys('scan:').map(k => k.slice(5)));
    for (const market of Object.keys(cfg.markets || {})) {
      const count = sc.list ? sc.list.symbols.filter(x => C.marketOf(x.symbol) === market).length : 0;
      if (!count) continue;
      const s = sc.state[market] || {};
      const name = cfg.markets[market].name;
      const failed = (s.failed || []).length;
      let text;
      if (s.cursor) text = `${name}: ${s.cursor} of ${count} scanned, carrying on soon`;
      else if (s.holiday && s.day) text = `${name}: closed on ${C.niceDate(s.day)}, nothing new`;
      else if (s.at) text = `${name}: ${s.scanned || count} symbols scanned ${C.stamp(s.at)}` + (failed ? ` · ${failed} could not be read` : '');
      else if (sc.list.symbols.some(x => C.marketOf(x.symbol) === market && saved.has(x.symbol))) text = `${name}: ${count} symbols, from the prices in the update until the first scan after its close`;
      else text = `${name}: ${count} symbols, not scanned yet`;
      lines.push(h('div', { class: 't-body-s muted', role: failed ? 'button' : null, onclick: failed ? () => failedDialog(name, s.failed) : null }, text));
    }
    return lines;
  }

  function failedDialog(name, failed) {
    U.dialog(close => ({
      title: `Not read · ${name}`,
      body: h('div', { class: 't-body-m', style: 'max-height:50vh;overflow:auto' },
        failed.map(f => h('div', { style: 'padding:4px 0' }, h('b', null, f.symbol), ' · ', h('span', { class: 'muted' }, f.error)))),
      actions: [['Close', close]]
    }));
  }

  function hitRow(x) {
    const watched = M.assets.some(a => a.symbol === x.symbol && a.fast === x.fast && a.slow === x.slow && a.tf === x.tf && a.kind === x.kind);
    const days = C.daysSince(x.date);
    return h('div', { class: 'card tight', role: 'button', onclick: () => openHit(x) },
      h('div', { class: 'hrow' },
        h('div', { class: 'dot ' + C.tone(x, x.up) }, x.up ? '↑' : '↓'),
        h('div', { class: 'grow', style: 'margin-left:12px;min-width:0' },
          h('div', { class: 't-body-l one-line', style: 'font-weight:600' }, x.name === x.symbol ? x.symbol.replace(/\.BK$/, '') : x.name),
          h('div', { class: 't-body-s muted one-line' }, x.symbol)),
        x.trend && x.trend.length >= 2 ? U.spark(x.trend, x.trend[x.trend.length - 1] >= x.trend[0]) : null,
        x.price != null ? h('div', { class: 'right', style: 'margin-left:8px' }, h('div', { class: 't-body-m', style: 'font-weight:600' }, C.money(x.price)),
          x.change != null ? h('div', { class: 't-label-m ' + (x.change >= 0 ? 'up' : 'down') }, C.signed(x.change)) : null) : null,
        watched ? h('div', { class: 'up', style: 'margin-left:4px', 'aria-label': 'On a watchlist with this crossing' }, U.icon('check'))
          : U.iconBtn('add', `Add ${x.symbol} to a watchlist`, e => {
            e.stopPropagation();
            addHit(x);
          }, { class: 'iconbtn primary' })),
      h('div', { class: 't-body-s mt8' + (days <= 1 ? '' : ' muted') }, `${C.crossText(C.ruleAsset(x), x.up)} · ${C.barDate(x.date, x.tf, false)} · ${C.ago(x.date)}`));
  }

  /** Adds a found symbol to a watchlist: the one on screen when there is one list, else the user picks. */
  function addHit(x) {
    const label = x.name === x.symbol ? x.symbol.replace(/\.BK$/, '') : x.name;
    const done = list => {
      M.addFromScan(x, list.id);
      U.toast(`Added ${label} to ${list.name} with ${ruleName(x)}.`);
    };
    if (M.lists.length === 1) return done(M.lists[0]);
    U.dialog(close => ({
      title: `Add ${label} to`,
      body: h('div', { class: 'wrapflow' }, M.lists.map(l => U.chip(l.name, l.symbols.includes(x.symbol), () => {
        close();
        done(l);
      }))),
      actions: [['Cancel', close]]
    }));
  }

  /** Opens a found symbol's own page, with its chart, whether or not it is on a watchlist. */
  function openHit(x) {
    const keep = document.querySelector('[data-keep=scan]');
    st.hit = { x, frame: x.tf, back: keep ? keep.scrollTop : 0 };
    go('s:' + x.symbol);
  }
  /** Opens the chart page of any symbol, crossing or not (from the Scan tab's search). */
  function openLook(item) {
    const keep = document.querySelector('[data-keep=scan]');
    const listed = (M.scan.list && M.scan.list.symbols.find(x => x.symbol === item.symbol)) || null;
    const x = { symbol: item.symbol, name: listed ? listed.name : (item.name || item.symbol), lists: listed ? listed.lists : [], look: true, tf: '1d' };
    st.hit = { x, frame: '1d', back: keep ? keep.scrollTop : 0 };
    go('s:' + x.symbol);
  }
  /** Puts a looked-up symbol on a watchlist with EMA 50 / 200: the one on screen when there is one list, else the user picks. */
  function addLook(x, label) {
    const done = list => {
      M.add(label, x.symbol, list.id);
      U.toast(`Added ${label} to ${list.name}.`);
    };
    if (M.lists.length === 1) return done(M.lists[0]);
    U.dialog(close => ({
      title: `Add ${label} to`,
      body: h('div', { class: 'wrapflow' }, M.lists.map(l => U.chip(l.name, l.symbols.includes(x.symbol), () => {
        close();
        done(l);
      }))),
      actions: [['Cancel', close]]
    }));
  }
  const hitPrices = new Map(); // "symbol|tf" → {bars, busy, failed, at}: fetched for looking only, not saved
  function hitBars(symbol, tf) {
    const key = symbol + '|' + tf;
    const v = hitPrices.get(key);
    if (v && (v.busy || Date.now() - v.at < 30 * 60000)) return v;
    const next = { bars: v ? v.bars : null, busy: true, failed: false, at: Date.now() };
    hitPrices.set(key, next);
    K.fetch(symbol, tf).then(bars => {
      next.bars = bars && bars.closes.length ? bars : next.bars;
      next.failed = !next.bars;
    }, e => {
      EMA.host.log(`no ${tf} prices for ${symbol}: ${e.message}`);
      next.failed = true;
    }).then(() => {
      next.busy = false;
      if (st.hit && st.hit.x.symbol === symbol) EMA.draw();
    });
    return next;
  }
  /** Back from a found symbol's page to the Scan tab, where it was. */
  V.hitBack = () => {
    const back = st.hit ? st.hit.back : 0;
    st.hit = null;
    go('home');
    const el = document.querySelector('[data-keep=scan]');
    if (el) el.scrollTop = back;
  };

  /** The page of a symbol found by the scan: its chart on the crossing that found it, past crossings, Add. */
  V.scanHit = symbol => {
    const s = st.hit;
    if (!s || s.x.symbol !== symbol) {
      setTimeout(() => go('home'), 0);
      return h('div', { class: 'screen' });
    }
    const x = s.x;
    const label = x.name === x.symbol ? x.symbol.replace(/\.BK$/, '') : x.name;
    const frame = s.frame;
    const view = C.asset({ id: 'view', name: label, symbol, fast: 50, slow: 200, tf: frame });
    const rule = x.look ? view : C.ruleAsset(x, x.symbol, label); // a looked-up symbol has no crossing: EMA 50 / 200 is shown
    const onChart = x.look || frame !== x.tf ? view : rule;
    const v = hitBars(symbol, frame);
    const bars = v.bars;
    const kids = [];
    const quote = C.quoteOf(frame === '1d' ? bars : hitBars(symbol, '1d').bars); // the price is always the daily one
    if (quote) kids.push(priceHeader(quote));
    if (x.look) {
      kids.push(h('div', { class: 't-body-s muted', style: 'margin-bottom:8px' }, x.lists.length
        ? `On the scan list (${x.lists.join(', ')}), with no recent crossing`
        : 'Not on the scan list'));
    } else kids.push(h('div', { class: 'card tight', style: 'margin-bottom:12px' },
      h('div', { class: 't-title-m ' + C.tone(x, x.up) }, (x.up ? '↑ ' : '↓ ') + C.crossText(rule, x.up)),
      h('div', { class: 't-body-m mt4' }, `${C.barDate(x.date, x.tf)} · ${C.ago(x.date)} · close ${C.money(x.close)} ${x.currency || ''}`.trim()),
      h('div', { class: 't-body-s muted mt4' }, `Found by the scan · on ${x.lists.join(', ')}`)));
    kids.push(h('div', { style: 'margin-bottom:8px' }, U.seg(EMA.catalog.frames, frame, tf => {
      s.frame = tf;
      EMA.draw();
    })));
    if (bars && bars.closes.length >= 2) {
      const key = 'scan:' + symbol + '|' + frame;
      kids.push(EMA.chart(bars, onChart, st.charts[key] || (st.charts[key] = {})));
      if (onChart.id === 'view' && !x.look) kids.push(h('div', { class: 't-body-s muted mt8' }, `The scan found a ${C.tfWord(x.tf)} crossing, so the ${C.tfWord(frame)} chart shows EMA 50 / 200.`));
    } else if (v.failed) {
      kids.push(U.card(null, U.empty(`Couldn't load ${C.tfWord(frame)} prices`, 'Check your connection, then pick the timeframe again.')));
    } else {
      kids.push(U.card(null, U.empty(`Loading ${C.tfWord(frame)} prices…`, 'This takes a moment.')));
    }
    const watched = M.has(symbol);
    if (x.look) {
      kids.push(h('div', { class: 'hrow mt16', style: 'gap:8px' },
        watched ? U.btn('Open on watchlist', () => go('d:' + symbol)) : U.btn('Add to watchlist', () => addLook(x, label))));
      kids.push(h('div', { class: 't-body-s muted mt8' }, watched
        ? 'It is on a watchlist already, with its alerts.'
        : 'It is not on a watchlist, so no alerts come from it. Adding it puts it on one with EMA 50 / 200.'));
    } else {
      kids.push(h('div', { class: 'hrow mt16', style: 'gap:8px' },
        U.btn(watched ? 'Add this crossing to a watchlist' : 'Add to watchlist', () => addHit(x)),
        watched ? U.btn('Open on watchlist', () => go('d:' + symbol), 'outline') : null));
      kids.push(h('div', { class: 't-body-s muted mt8' }, watched
        ? 'It is on a watchlist already. Adding puts this crossing on it too, with alerts.'
        : 'It is not on a watchlist, so no alerts come from it. Adding it puts it on one with this crossing.'));
    }
    if (bars && (x.look || frame === x.tf) && bars.closes.length >= C.need(rule)) {
      const crosses = C.crosses(rule, bars.closes);
      kids.push(trackRecord(bars, rule));
      kids.push(h('div', { class: 'section' }, `Past crossings · ${C.assetLabel(rule)}`),
        U.card({ style: 'padding:6px 16px' },
          crosses.length ? null : h('div', { class: 't-body-m muted', style: 'padding:10px 0' }, 'No crossing in the price history available.'),
          crosses.slice(-8).reverse().map(c => h('div', { class: 'hrow', style: 'padding:10px 0' },
            h('div', { class: C.tone(rule, c.up), style: 'width:24px;font-weight:700' }, c.up ? '↑' : '↓'),
            h('div', { class: 'grow' }, h('div', { class: 't-body-m' }, C.eventWord(rule, c.up)), h('div', { class: 't-body-s muted' }, C.barDate(bars.dates[c.index], rule.tf))),
            h('div', { class: 't-body-m', style: 'font-weight:500' }, C.money(bars.closes[c.index]))))));
    }
    kids.push(h('div', { class: 't-body-s muted mt16' }, 'The scan describes what prices did. It is not advice to buy or sell.'));
    return h('div', { class: 'screen' },
      U.subTop(label, V.hitBack, symbol),
      h('div', { class: 'body end', style: 'padding-bottom:calc(32px + var(--ibx))', 'data-keep': 's:' + symbol }, kids));
  };

  function customRuleDialog() {
    const digits = e => {
      e.target.value = e.target.value.replace(/\D/g, '').slice(0, 3);
    };
    const fast = h('input', { id: 'sfast', type: 'text', inputmode: 'numeric', oninput: digits });
    const slow = h('input', { id: 'sslow', type: 'text', inputmode: 'numeric', oninput: digits });
    let tf = '1d';
    U.dialog((close, redraw) => ({
      title: 'Your own EMA rule',
      body: h('div', null,
        h('div', { class: 't-body-m muted' }, 'The scan finds the symbols where the fast EMA crossed the slow one. Fast 1 means the price itself.'),
        h('div', { class: 'mt12' }, U.seg([['1d', 'Daily'], ['1wk', 'Weekly']], tf, v => {
          tf = v;
          redraw();
        })),
        h('div', { class: 'hrow gap mt12', style: 'align-items:flex-start' },
          h('label', { class: 'field grow' }, h('span', null, 'Fast EMA'), fast),
          h('label', { class: 'field grow' }, h('span', null, 'Slow EMA'), slow))),
      actions: [['Cancel', close], ['Add rule', () => {
        const f = parseInt(fast.value, 10), sl = parseInt(slow.value, 10);
        if (!M.addRule({ kind: 'ema', fast: f, slow: sl, tf })) return U.toast('The slow EMA must be longer than the fast one, up to 400.');
        close();
      }]]
    }));
  }

  /** The rules the scan looks for, which to show, and the scan's own switches. */
  function scanRules() {
    const sc = M.scan.settings || EMA.scan.settings();
    const cfg = EMA.catalog.scan || {};
    const presets = new Set((cfg.rules || []).map(C.ruleId));
    return U.card(null,
      h('div', { class: 't-title-m' }, 'What the scan looks for'),
      h('div', { class: 't-body-s muted mt4' }, 'Tap a rule to turn it on or off. Changes show at once, from the prices already saved.'),
      h('div', { class: 'wrapflow mt12' }, sc.rules.map((r, i) => {
        const chip = U.chip(ruleName(r), r.on, () => M.toggleRule(i));
        if (!presets.has(C.ruleId(r))) {
          chip.appendChild(h('span', {
            class: 'muted', style: 'margin-left:6px', role: 'button', 'aria-label': 'Remove this rule', onclick: e => {
              e.stopPropagation();
              M.removeRule(i);
            }
          }, '×'));
        }
        return chip;
      }), U.chip('Your own', false, customRuleDialog, 'add')),
      h('div', { class: 't-body-s muted mt8' }, 'EMA 50 / 200 is the golden and death cross. RSI finds the RSI leaving 30 to 70; MACD finds it crossing its signal line. Weekly rules use each finished week.'),
      h('div', { class: 't-title-s mt16' }, 'Recent means'),
      h('div', { class: 'mt8' }, U.seg((cfg.days || [1, 3, 5, 10]).map(d => [d, d === 1 ? 'Last day' : `${d} days`]), sc.days, days => M.setScan({ days }))),
      h('div', { class: 't-body-s muted mt6' }, 'Trading days. Weekly rules look back over the same span in weeks, at least one.'),
      h('div', { class: 'mt12' }, U.switchRow('Notification after a scan', `When it finds new crossings. One that would arrive in the night waits until ${String(cfg.noticeHour == null ? 7 : cfg.noticeHour).padStart(2, '0')}:00.`, sc.notify, notify => M.setScan({ notify }))),
      h('div', { class: 'mt4' }, U.switchRow('Scan after each close', 'Thai shares after the Thai close, US shares after the US close, on each market\'s own clock. Weekends and holidays are skipped.', sc.scanOn, scanOn => M.setScan({ scanOn }))));
  }

  /**
   * Does a scan symbol match what was typed in the Scan tab's search box? The symbol with or without ".BK",
   * or any part of the name. Capitals do not matter.
   */
  const scanMatch = (x, q) => {
    const sym = x.symbol.toUpperCase(), up = q.toUpperCase();
    return sym.includes(up) || sym.replace(/\.BK$/, '').includes(up) || String(x.name || '').toUpperCase().includes(up);
  };
  /** A symbol typed exactly (PTT or PTT.BK) is put first. */
  const scanExact = (x, q) => {
    const sym = x.symbol.toUpperCase(), up = q.toUpperCase();
    return sym === up || sym.replace(/\.BK$/, '') === up;
  };

  const scanProgressText = () => `Scanning… ${M.scan.done} of ${M.scan.total}`;
  /**
   * Shows the scan's progress without drawing the tab again. Drawing it for every symbol scanned threw the
   * Scan tab back to its top on the phone, so during a scan only this line changes.
   */
  V.scanProgress = () => {
    const el = document.getElementById('scanprogress');
    if (el) el.textContent = scanProgressText();
  };

  /**
   * Yahoo's answers for what was typed in the Scan tab's search box, so that any symbol can be looked up, scanned
   * or not. Asked after a pause in typing; `refill` puts the answer on screen when it comes.
   */
  const scanLook = { q: '', results: null, busy: false, failed: false, timer: 0, seq: 0, refill: null };
  function lookUp(q) {
    if (q === scanLook.q) return;
    clearTimeout(scanLook.timer);
    const seq = ++scanLook.seq;
    Object.assign(scanLook, { q, results: null, failed: false, busy: !!q });
    if (!q) return;
    scanLook.timer = setTimeout(async () => {
      let results = [], failed = false;
      try {
        results = await K.search(q);
      } catch (e) {
        failed = true;
      }
      if (seq !== scanLook.seq) return;
      Object.assign(scanLook, { results, failed, busy: false });
      if (scanLook.refill) scanLook.refill();
    }, 350);
  }
  V.scanLook = scanLook;

  /** A symbol to look at, crossing or not: tapping opens its chart page. */
  function lookRow(item) {
    return h('div', { class: 'card tight', role: 'button', onclick: () => openLook(item) },
      h('div', { class: 'hrow' },
        h('div', { class: 'grow', style: 'min-width:0' },
          h('div', { class: 't-body-l one-line', style: 'font-weight:600' }, item.title || (item.name === item.symbol ? item.symbol.replace(/\.BK$/, '') : item.name)),
          h('div', { class: 't-body-s muted one-line' }, item.detail || item.symbol)),
        M.has(item.symbol) ? h('div', { class: 'up', style: 'margin-left:4px', 'aria-label': 'On a watchlist' }, U.icon('check')) : null));
  }

  /** The list under the search box: the crossings that match, then any other symbol that matches, to look at. */
  function scanResults(sc, hits, byFilters, q) {
    const out = [];
    let shown = hits.filter(byFilters);
    if (!q) {
      if (!shown.length) out.push(U.empty('No recent crossings', hits.length ? 'None match these filters.' : 'None of the symbols crossed in that span. Try a longer span or more rules below.'));
      else {
        out.push(h('div', { class: 'listhead' }, `${shown.length} recent crossing${shown.length === 1 ? '' : 's'}`));
        for (const x of shown.slice(0, 200)) out.push(hitRow(x));
        if (shown.length > 200) out.push(h('div', { class: 't-body-s muted center' }, `And ${shown.length - 200} more. Narrow it down with the filters or the search.`));
      }
      return out;
    }
    shown = shown.filter(x => scanMatch(x, q));
    shown = shown.filter(x => scanExact(x, q)).concat(shown.filter(x => !scanExact(x, q)));
    const hidden = hits.filter(x => scanMatch(x, q) && !byFilters(x)).length;
    if (shown.length) {
      out.push(h('div', { class: 'listhead' }, `${shown.length} recent crossing${shown.length === 1 ? '' : 's'} matching “${q}”`));
      for (const x of shown.slice(0, 50)) out.push(hitRow(x));
    }
    if (hidden) out.push(h('div', { class: 't-body-s muted' }, `${hidden} more crossing${hidden === 1 ? '' : 's'} match “${q}” but not the filters above.`));
    // Any other symbol, scanned or not, can be opened to see its chart.
    const crossed = new Set(hits.map(x => x.symbol));
    const seen = new Set();
    const others = [];
    const take = item => {
      if (crossed.has(item.symbol) || seen.has(item.symbol)) return;
      seen.add(item.symbol);
      others.push(item);
    };
    const listed = sc.list.symbols.filter(x => scanMatch(x, q));
    listed.filter(x => scanExact(x, q)).concat(listed.filter(x => !scanExact(x, q))).slice(0, 20)
      .forEach(x => take({ symbol: x.symbol, name: x.name, detail: `${x.symbol} · on ${x.lists.join(', ')} · no recent crossing` }));
    for (const r of scanLook.results || []) take({ symbol: r.symbol, name: r.name, detail: r.detail });
    const typed = q.toUpperCase();
    if (!scanLook.busy && !others.length && !shown.length && /^[A-Z0-9.^=-]{1,15}$/.test(typed)) {
      take({ symbol: typed, name: typed, title: `Open “${typed}” anyway`, detail: `${typed} · not found by Yahoo search; its prices may still load` });
    }
    if (others.length) {
      out.push(h('div', { class: 'listhead' }, shown.length ? 'Other symbols' : `Symbols matching “${q}”`));
      for (const item of others) out.push(lookRow(item));
    }
    if (scanLook.busy) out.push(h('div', { class: 't-body-s muted' }, 'Searching Yahoo…'));
    else if (scanLook.failed) out.push(h('div', { class: 't-body-s muted' }, "Yahoo search isn't reachable right now, so only the scan's own symbols are shown. Check your connection."));
    if (!shown.length && !others.length && !scanLook.busy) out.push(U.empty(`Nothing found for “${q}”`, 'Try the symbol as Yahoo writes it, for example PTT.BK, AAPL or BTC-USD.'));
    return out;
  }

  function scanTab(wrap) {
    const sc = M.scan;
    if (!sc.list) {
      M.reloadScan();
      return h('div', { class: 'body' });
    }
    if (sc.running) wrap.appendChild(h('div', { class: 'progress' }));
    const hits = sc.results.hits || [];
    const lists = sc.list.lists.map(l => l.name);
    const byFilters = x => (!scanFilter.list || x.lists.includes(scanFilter.list)) && (!scanFilter.side || (scanFilter.side === 'up') === x.up);
    const kids = [];
    kids.push(h('div', null, sc.running
      ? h('div', { class: 't-body-m', id: 'scanprogress' }, scanProgressText())
      : scanStatus()));
    if (sc.list.skipped.length) {
      kids.push(h('div', { class: 't-body-s err' }, `${sc.list.skipped.length} line${sc.list.skipped.length === 1 ? '' : 's'} of the list could not be read: ` +
        sc.list.skipped.slice(0, 3).map(x => `line ${x.line} (${x.why})`).join(', ')));
    }
    // The search box. Typing changes only the list below it, not the whole tab, so the keyboard stays as it is.
    const results = h('div', { class: 'list tight', style: 'padding:0' });
    const input = h('input', {
      id: 'scanq', type: 'text', value: scanFilter.q, placeholder: 'Search any symbol or name', autocapitalize: 'characters', autocomplete: 'off',
      autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'search', 'aria-label': 'Search for a symbol'
    });
    const trail = h('div', { class: 'trail' });
    const fillResults = () => {
      const q = scanFilter.q.trim();
      trail.replaceChildren(q ? U.iconBtn('close', 'Clear the search', () => {
        input.value = scanFilter.q = '';
        fillResults();
        input.focus();
      }) : '');
      lookUp(q);
      scanLook.refill = () => {
        if (results.isConnected) results.replaceChildren(...scanResults(sc, hits, byFilters, scanFilter.q.trim()));
      };
      results.replaceChildren(...scanResults(sc, hits, byFilters, q));
    };
    input.addEventListener('input', () => {
      scanFilter.q = input.value;
      fillResults();
    });
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') input.blur(); // closes the keyboard so the results can be seen
    });
    if (sc.results.at) kids.push(h('div', { class: 'search', style: 'margin:0' }, h('div', { class: 'lead' }, U.icon('search')), input, trail));
    kids.push(h('div', { class: 'wrapflow' },
      U.chip('All', !scanFilter.list, () => {
        scanFilter.list = '';
        EMA.draw();
      }), lists.map(n => U.chip(n, scanFilter.list === n, () => {
        scanFilter.list = n;
        EMA.draw();
      })),
      U.chip('↑ Up', scanFilter.side === 'up', () => {
        scanFilter.side = scanFilter.side === 'up' ? '' : 'up';
        EMA.draw();
      }),
      U.chip('↓ Down', scanFilter.side === 'down', () => {
        scanFilter.side = scanFilter.side === 'down' ? '' : 'down';
        EMA.draw();
      })));
    if (sc.results.at) {
      fillResults();
      kids.push(results);
    } else {
      const seeded = !!(EMA.pack.files || {})['data/scan-seed.json'];
      kids.push(U.empty('No scan yet', (seeded
        ? `The app already holds 5 years of prices for ${sc.list.symbols.length} symbols, so the first scan only adds the weeks since. `
        : `The first scan downloads 5 years of prices for ${sc.list.symbols.length} symbols. `) +
        `At 2 requests a second that takes about ${Math.max(1, Math.round(sc.list.symbols.length / 2 / 60))} minutes. ` +
        'After that each scan takes only the latest prices. It also runs by itself after each market closes.', U.btn(sc.running ? 'Scanning…' : 'Scan now', M.scanNow, '', sc.running)));
    }
    const stale = (sc.results.stale || []).filter(x => !scanFilter.list || x.lists.includes(scanFilter.list));
    if (stale.length) {
      kids.push(h('div', { class: 't-body-s muted' }, `No recent prices, so not scanned: ` +
        stale.slice(0, 10).map(x => `${x.symbol} (last ${C.niceDate(x.last)})`).join(', ') + (stale.length > 10 ? ` and ${stale.length - 10} more` : '') +
        '. Yahoo has nothing newer: the share may be suspended or renamed.'));
    }
    kids.push(scanRules());
    const kb = Math.round(EMA.scan.size() / 1024);
    kids.push(U.card(null, h('div', { class: 't-title-m' }, 'Saved for the scan'),
      h('div', { class: 't-body-m muted mt4' }, `${kb >= 1024 ? (kb / 1024).toFixed(1) + ' MB' : kb + ' KB'} of prices on this phone. Clearing them means the next scan downloads 5 years again.`),
      h('div', { class: 'mt8' }, U.btn('Clear', () => U.dialog(close => ({
        title: 'Clear the scan?',
        body: h('div', { class: 't-body-m muted' }, 'Its saved prices and results are deleted. Your watchlists are not touched.'),
        actions: [['Keep', close], ['Clear', () => {
          close();
          M.clearScan();
        }, 'danger']]
      })), 'outline', sc.running))));
    kids.push(h('div', { class: 't-body-s muted' }, 'The scan describes what prices did. It is not advice to buy or sell.'));
    return h('div', { class: 'body list tight', 'data-keep': 'scan' }, kids);
  }

  // --- the five tabs ---
  V.home = () => {
    const tab = st.tab;
    const wrap = h('div', { class: 'wrap' });
    const body = tab === 0 ? watchlist(wrap) : tab === 1 ? alerts() : tab === SCAN ? scanTab(wrap) : tab === 3 ? articles() : settings();
    if (tab === 0 && M.checking) wrap.appendChild(h('div', { class: 'progress' }));
    wrap.appendChild(body);
    if (tab === 0) wrap.appendChild(h('button', { class: 'fab', onclick: () => go('add') }, U.icon('add'), 'Add asset'));
    const tabs = [['list', 'Watchlist'], ['bell', 'Alerts'], ['search', 'Scan'], ['info', 'Articles'], ['settings', 'Settings']];
    return h('div', { class: 'screen' },
      h('div', { class: 'top' },
        h('div', { class: 'titles' }, h('div', { class: 't-headline one-line' }, tab === 0 ? M.list().name : tabs[tab][1]),
          tab === 0 ? h('div', { class: 't-body-s muted' }, C.checkedText(M.lastChecked)) : null,
          tab === SCAN && M.scan.list ? h('div', { class: 't-body-s muted' }, `${M.scan.list.symbols.length} symbols · ${M.scan.list.lists.map(l => l.name).join(', ')}`) : null),
        tab === 0 ? U.iconBtn('refresh', 'Check prices now', () => M.refresh(false), { disabled: M.checking || M.scan.running }) : null,
        tab === SCAN ? U.iconBtn('refresh', 'Scan now', M.scanNow, { disabled: M.scan.running || M.checking }) : null,
        tab === 0 ? U.iconBtn('more', 'More', e => U.menu(e.currentTarget, [
          ['Reorder or move assets', () => go('order')], ['New watchlist', () => listNameDialog(null)], ['Rename this watchlist', () => listNameDialog(M.list())]]
          .concat(M.lists.length > 1 ? [['Delete this watchlist', () => deleteListDialog(M.list())]] : []))) : null),
      wrap,
      h('div', { class: 'nav' }, tabs.map((t, i) => h('button', {
        class: i === tab ? 'on' : '', onclick: () => {
          st.tab = i;
          EMA.draw();
        }
      }, h('div', { class: 'ind' }, U.icon(t[0])), t[1]))));
  };

  // --- reorder with arrows ---
  V.order = () => {
    const groups = M.groups();
    return h('div', { class: 'screen' }, U.subTop('Reorder or move', () => go('home'), M.list().name),
      h('div', { class: 'body end', style: 'padding:0 0 24px', 'data-keep': 'order' },
        groups.length ? null : h('div', { class: 't-body-m muted', style: 'padding:16px' }, 'This watchlist is empty.'),
        h('div', { class: 't-body-s muted', style: 'padding:4px 16px 8px' }, 'The arrows move an asset up or down. ⇄ moves it to another watchlist.'),
        groups.map((g, i) => h('div', { class: 'row' },
        h('div', { class: 'grow' }, h('div', { class: 't-body-l one-line', style: 'font-weight:500' }, g.name), h('div', { class: 't-body-m muted' }, g.symbol)),
        U.iconBtn('move', `Move ${g.name} to another watchlist`, () => moveDialog(g)),
        U.iconBtn('up', `Move ${g.name} up`, () => M.move(g.symbol, -1), { disabled: i === 0 }),
        U.iconBtn('down', `Move ${g.name} down`, () => M.move(g.symbol, 1), { disabled: i === groups.length - 1 })))));
  };

  // --- the change log ---
  V.news = () => {
    if (!st.news) {
      st.news = [];
      EMA.text('data/changelog.md').then(t => {
        st.news = t.split('\n').map(l => l.trimEnd()).filter(l => l.trim() && !l.startsWith('# '));
        EMA.draw();
      }).catch(() => {
        st.news = ['The change log could not be read.'];
        EMA.draw();
      });
    }
    return h('div', { class: 'screen' }, U.subTop("What's new", () => go('home')),
      h('div', { class: 'body end', style: 'padding:0 20px 32px', 'data-keep': 'news' }, U.md(st.news, 'Version ')));
  };

  // --- one article: the full version with its figures is a web page beside the text file ---
  V.article = name => {
    const list = M.articles();
    if (!list) {
      M.loadArticles().then(EMA.draw);
      return h('div', { class: 'screen' }, U.subTop('Article', () => go('home')));
    }
    const a = list.find(x => x.name === name);
    const dark = M.dark();
    if (!st.article || st.article.name !== name || st.article.dark !== dark) {
      st.article = { name, dark, page: undefined };
      const mine = st.article;
      EMA.text(`articles/${name}.html`).then(t => {
        mine.page = t.replace('<html', `<html data-theme="${dark ? 'dark' : 'light'}"`);
      }).catch(() => {
        mine.page = null;
      }).then(() => {
        if (st.article === mine) EMA.draw();
      });
    }
    const top = U.subTop(a && a.number ? 'Article ' + a.number : 'Article', () => go('home'));
    if (!a) return h('div', { class: 'screen' }, top, h('div', { class: 'body' }, U.empty('This article is no longer in the app', 'Go back to see what there is to read.')));
    const page = st.article.page;
    // While the page is shown it is left alone: drawing it again would lose the reader's place.
    EMA.keep = `a:${name}:${dark}:${page === undefined ? 0 : 1}`;
    if (page === undefined) return h('div', { class: 'screen' }, top);
    if (page) {
      // The page runs in a sandbox: its own script draws the figures, and it cannot leave the article.
      return h('div', { class: 'screen' }, top, h('iframe', { class: 'reader', sandbox: 'allow-scripts', srcdoc: page }));
    }
    return h('div', { class: 'screen' }, top, h('div', { class: 'body end', style: 'padding:0 20px 40px' },
      h('div', { class: 't-headline-m' }, a.title),
      a.date ? h('div', { class: 't-title-s muted mt8' }, (a.number ? `No. ${a.number}  ·  ` : '') + C.niceDate(a.date, true)) : null,
      U.md(a.body)));
  };

  // --- adding an asset ---
  V.add = () => {
    const a = st.add || (st.add = { query: '', results: null, busy: false, failed: false, timer: 0, seq: 0 });
    const list = h('div', { class: 'body end', style: 'padding:8px 0 24px' });
    const trail = h('div', { class: 'trail' });
    const input = h('input', {
      id: 'q', type: 'text', value: a.query, placeholder: 'Search a name or symbol', autocapitalize: 'off', autocomplete: 'off',
      autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'search'
    });
    const pick = hit => {
      if (!M.onList(hit.symbol)) M.add(hit.name, hit.symbol);
      go('d:' + hit.symbol);
    };
    const row = hit => h('div', { class: 'row', role: 'button', onclick: () => pick(hit) },
      h('div', { class: 'grow' }, h('div', { class: 't-body-l one-line', style: 'font-weight:500' }, hit.title || hit.name), h('div', { class: 't-body-m muted one-line' }, hit.detail)),
      h('div', { class: M.onList(hit.symbol) ? 'up' : 'primary' }, U.icon(M.onList(hit.symbol) ? 'check' : 'add')));
    const header = text => h('div', { class: 'listhead', style: 'margin:16px 16px 4px' }, text);
    const note = text => h('div', { class: 't-body-m muted', style: 'padding:16px' }, text);

    const fill = () => {
      const typed = a.query.trim();
      trail.replaceChildren(a.busy ? h('div', { class: 'spinner' }) : a.query ? U.iconBtn('close', 'Clear', () => {
        input.value = a.query = '';
        typedChanged();
        input.focus();
      }) : '');
      if (a.results == null) return list.replaceChildren(header('Popular'), ...EMA.catalog.popular.map(row));
      const kids = [];
      if (a.failed) kids.push(note("Search isn't reachable right now. Check your connection."));
      else if (!a.results.length && !a.busy) kids.push(note(`Nothing found for “${typed}”.`));
      // Series the app calculates itself are not in the search service: match them here.
      const low = typed.toLowerCase();
      for (const symbol of Object.keys(EMA.catalog.derived || {})) {
        const d = EMA.catalog.derived[symbol];
        if (d.name.toLowerCase().includes(low) || (d.words || '').includes(low)) kids.push(row({ symbol, name: d.name, detail: `Calculated · ${d.base} in ${d.currency}` }));
      }
      for (const hit of a.results) kids.push(row(hit));
      // A company that is about to list has no search result yet, but can still be watched.
      const symbol = typed.toUpperCase();
      if (!a.busy && !a.failed && !a.results.length && /^[A-Z0-9.^=-]{1,15}$/.test(symbol)) {
        kids.push(header('Not listed yet?'), row({ symbol, name: symbol, title: `Watch “${symbol}” anyway`, detail: 'You get an alert on its first trading day' }));
      }
      list.replaceChildren(...kids);
    };
    const typedChanged = () => {
      const typed = a.query.trim();
      clearTimeout(a.timer);
      a.failed = false;
      const seq = ++a.seq;
      if (!typed) {
        a.results = null;
        a.busy = false;
        return fill();
      }
      a.busy = true;
      fill();
      a.timer = setTimeout(async () => { // wait for a pause in typing
        let results = [], failed = false;
        try {
          results = await K.search(typed);
        } catch (e) {
          failed = true;
        }
        if (seq !== a.seq) return;
        Object.assign(a, { results, failed, busy: false });
        fill();
      }, 350);
    };
    input.addEventListener('input', () => {
      a.query = input.value;
      typedChanged();
    });
    fill();
    if (!a.opened) {
      a.opened = true;
      setTimeout(() => input.focus(), 60);
    }
    return h('div', { class: 'screen' }, U.subTop('Add asset', () => go('home')),
      h('div', { class: 'search' }, h('div', { class: 'lead' }, U.icon('search')), input, trail), list);
  };

  // --- the asset screen ---
  const stat = (label, value) => h('div', { class: 'stat' }, h('div', { class: 't-label-s muted' }, label || ' '), h('div', { class: 't-body-m one-line', style: 'font-weight:600' }, value || ' '));

  /** The price at the top of a page. With `symbol`, a live price of it (EMA.live) is shown when newer. */
  function priceHeader(q, symbol) {
    const v = symbol ? liveView(q, symbol) : null;
    const price = v ? v.price : q.price, change = v ? v.change : q.change;
    return [h('div', { class: 'hrow bottom', style: 'padding-top:4px' },
      h('div', { class: 't-display', id: symbol ? 'livep' : null }, C.money(price)),
      h('div', { class: 't-title-m muted', style: 'margin:0 0 6px 8px;font-weight:500' }, q.currency),
      h('div', { class: 't-title-m ' + (change == null ? '' : change >= 0 ? 'up' : 'down'), id: symbol ? 'livec' : null, style: 'margin:0 0 6px 12px;font-weight:500' },
        change != null ? C.signed(change) : '')),
    h('div', { class: 't-body-s muted', id: symbol ? 'liven' : null, style: 'margin-bottom:16px' },
      v ? v.note : q.live && q.at > 0 ? 'Delayed price · ' + C.stamp(q.at * 1000) : 'Close on ' + C.niceDate(q.closeDate, true))];
  }

  /** The live price of `symbol` when it is newer than the quote: {price, change, note}, or null. */
  function liveView(q, symbol) {
    const p = EMA.live.priceOf(symbol);
    if (!p || p.at <= q.at * 1000) return null;
    const base = q.live ? q.prev : q.price; // the close the live price moves away from
    const age = Date.now() - p.at;
    const d = new Date(p.at);
    const time = C.stamp(p.at, d.toDateString() === new Date().toDateString()) + ':' + String(d.getSeconds()).padStart(2, '0');
    const behind = EMA.live.behind(age);
    return {
      price: p.price, change: base ? (p.price - base) / base * 100 : null,
      note: (behind ? 'Delayed' : 'Live') + ' · ' + p.source + ' · price at ' + time + (behind ? ' · ' + behind : '')
    };
  }

  /** A new live price: put it in the header of the open symbol page without drawing the page again. */
  EMA.live.onPrice(symbol => {
    const el = document.getElementById('livep');
    const q = C.quoteOf(M.barsOf(symbol));
    if (!el || !q) return;
    const v = liveView(q, symbol);
    if (!v) return;
    el.textContent = C.money(v.price);
    const c = document.getElementById('livec');
    if (c) {
      c.textContent = v.change != null ? C.signed(v.change) : '';
      c.className = 't-title-m ' + (v.change == null ? '' : v.change >= 0 ? 'up' : 'down');
    }
    const n = document.getElementById('liven');
    if (n) n.textContent = v.note;
  });

  /** The latest session's open, high, low and volume, the previous close, and the 52-week range. From daily bars. */
  function daySummary(bars) {
    if (!bars || !C.full(bars)) return null;
    const n = bars.closes.length;
    const day = bars.day || { open: bars.opens[n - 1], high: bars.highs[n - 1], low: bars.lows[n - 1], volume: bars.volumes[n - 1] };
    const prev = bars.price != null ? bars.prev : (n >= 2 ? bars.closes[n - 2] : null);
    const year = Math.max(0, n - 252);
    const high52 = Math.max(Math.max(...bars.highs.slice(year)), day.high);
    const low52 = Math.min(Math.min(...bars.lows.slice(year)), day.low);
    return U.card({ style: 'margin-bottom:12px' },
      h('div', { class: 'hrow' }, stat('Open', C.money(day.open)), stat('High', C.money(day.high)), stat('Low', C.money(day.low)), stat('Prev close', prev == null ? '–' : C.money(prev))),
      h('div', { class: 'hrow mt12' }, stat('Volume', day.volume > 0 ? C.compact(day.volume) : '–'), stat('52-wk high', C.money(high52)), stat('52-wk low', C.money(low52)), stat('', '')));
  }

  function crossingRow(a, e, selected, showChoice, onPick) {
    const state = e ? e.state : null;
    const settled = state === 'above' || state === 'below';
    let title;
    if (a.kind === 'rsi' && e && e.emaFast != null && (settled || state === 'between')) {
      title = `RSI ${e.emaFast.toFixed(0)} · ` + (state === 'above' ? `above ${a.slow}` : state === 'below' ? `below ${a.fast}` : `between ${a.fast} and ${a.slow}`);
    } else if (a.kind === 'rsi') title = `RSI ${a.fast} / ${a.slow}`;
    else if (a.kind === 'macd') title = settled ? `MACD is ${state} its signal line` : `MACD ${a.fast} / ${a.slow}`;
    else if (a.kind === 'level') title = settled ? `Price is ${state} ${C.levelText(a.slow)}` : `Price level ${C.levelText(a.slow)}`;
    else title = settled ? `${C.label(a.fast, a.kind)} is ${state} ${C.avgName(a.kind)} ${a.slow}` : C.pairLabel(a.fast, a.slow, '1d', a.kind);
    const closes = `${C.tfWord(a.tf)} closes`;
    const lead = a.tf === '1d' ? '' : closes[0].toUpperCase() + closes.slice(1) + ' · ';
    let sub;
    if (!e) sub = 'Loading…';
    else if (state === 'waiting') sub = 'Starts when the asset begins trading';
    else if (state === 'warming') sub = `Needs ${Math.max(1, e.need - e.bars)} more ${closes} before it can be tracked`;
    else if (e.crossDate && a.kind === 'rsi') sub = `${lead}Last ${e.crossUp ? 'rose above ' + a.slow : 'fell below ' + a.fast} on ${C.barDate(e.crossDate, a.tf)} · ${C.ago(e.crossDate)}`;
    else if (e.crossDate) sub = `${lead}Since ${C.barDate(e.crossDate, a.tf)} · ${C.ago(e.crossDate)}`;
    else sub = `${lead}No crossing in the price history`;
    return h('div', { class: 'card tight outlined hrow' + (selected && showChoice ? ' sel' : ''), role: showChoice ? 'button' : null, onclick: showChoice ? onPick : null },
      h('div', { class: 'dot ' + (!settled ? '' : C.tone(a, state === 'above')) }, !settled ? '•' : state === 'above' ? '↑' : '↓'),
      h('div', { class: 'grow', style: 'margin-left:12px' },
        h('div', { class: 't-body-l', style: 'font-weight:600' }, title),
        h('div', { class: 't-body-s muted' }, a.muted ? 'Muted · ' + sub : sub),
        e && e.near && e.gap != null ? h('div', { class: 't-body-s primary' }, `Closing in: ${Math.abs(e.gap).toFixed(1)}% apart`) : null),
      h('button', {
        class: 'iconbtn ' + (a.muted ? 'muted' : 'primary'), style: a.muted ? 'opacity:.4' : null,
        'aria-label': a.muted ? 'Muted. Tap to get notifications again' : 'Notifications on. Tap to mute',
        onclick: ev => {
          ev.stopPropagation();
          M.toggleMute(a.id);
        }
      }, U.icon('bell')),
      showChoice ? h('div', { class: 't-label-m ' + (selected ? 'primary' : 'muted') }, selected ? 'On chart' : 'Show') : null);
  }

  /** What the price did after this pair's earlier crossings on this asset. Counts are always shown with the shares. */
  function trackRecord(bars, asset) {
    const crosses = C.crosses(asset, bars.closes);
    const record = C.trackRecord(bars.closes, crosses);
    const pct = v => C.signed(v * 100, 1);
    const kids = [];
    for (const up of [true, false]) {
      const total = crosses.filter(x => x.up === up).length;
      kids.push(h('div', { class: 't-body-l ' + C.tone(asset, up), style: `font-weight:600;margin:${up ? 0 : 14}px 0 4px` },
        `${up ? '↑' : '↓'} ${C.afterWord(asset, up)} · ${total} time${total === 1 ? '' : 's'}`));
      if (total === 0) {
        kids.push(h('div', { class: 't-body-m muted' }, 'Has not happened in the price history the app holds.'));
        continue;
      }
      for (const o of record[up ? 'up' : 'down']) {
        kids.push(h('div', { class: 'hrow t-body-m', style: 'padding:3px 0;align-items:flex-start' },
          h('div', { class: 'muted', style: 'width:104px;flex:none' }, `${o.bars} ${C.unit(asset.tf)} later`),
          h('div', { class: 'grow' }, o.count === 0 ? 'too recent to tell' : `higher ${o.higher} of ${o.count} · middle ${pct(o.median)} · worst ${pct(o.worst)}`)));
      }
    }
    kids.push(h('div', { class: 't-body-s muted mt12' },
      "What this asset's own price did after earlier crossings, in the history the app holds. " +
      'A handful of events proves little, and none of it says what happens next.'));
    return [h('div', { class: 'section' }, `How it went before · ${C.assetLabel(asset)}`), U.card(null, kids)];
  }

  /** Asks before a backup replaces the watchlists: says what the file holds and what is on the phone now. */
  V.confirmRestore = (backup, restore) => {
    const symbols = list => new Set(list.map(a => a.symbol)).size;
    const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
    const names = backup.lists && backup.lists.length ? backup.lists.map(l => String(l.name || '')).filter(Boolean) : [];
    const there = `${count(symbols(backup.assets), 'asset')} with ${count(backup.assets.length, 'crossing')}` +
      (names.length ? ` on ${count(names.length, 'list')} (${names.join(', ')})` : ' on one list');
    const here = `${count(symbols(M.assets), 'asset')} with ${count(M.assets.length, 'crossing')} on ${count(M.lists.length, 'list')}`;
    U.dialog(close => ({
      title: 'Replace your watchlists?',
      body: h('div', null,
        h('div', { class: 't-body-m' }, `The backup holds ${there}.`),
        h('div', { class: 't-body-m mt8' }, `It replaces everything on this phone now: ${here}, and the settings saved in the backup.`),
        h('div', { class: 't-body-s muted mt8' }, 'To keep what you have, tap Cancel and save a backup first.')),
      actions: [['Cancel', close], ['Replace', () => {
        close();
        restore();
      }, 'danger']]
    }));
  };

  function renameDialog(g) {
    const input = h('input', { id: 'rename', type: 'text', value: g.name, maxlength: 40, autocomplete: 'off' });
    U.dialog(close => ({
      title: 'Rename',
      body: h('label', { class: 'field' }, h('span', null, 'Name shown in the list and in alerts'), input),
      actions: [['Cancel', close], ['Save', () => {
        if (!input.value.trim()) return;
        close();
        M.rename(g.symbol, input.value);
      }]]
    }));
  }

  function removeDialog(g) {
    const elsewhere = M.listsOf(g.symbol).filter(l => l.id !== M.listId);
    if (M.onList(g.symbol) && elsewhere.length) {
      return U.dialog(close => ({
        title: `Remove ${g.name}?`,
        body: h('div', { class: 't-body-m muted' }, `It is also on ${elsewhere.map(l => l.name).join(', ')}. ` +
          `Take it off ${M.list().name} only and keep its alerts, or stop watching it everywhere.`),
        actions: [['Keep', close], ['Everywhere', () => {
          close();
          M.remove(g.symbol);
          go('home');
        }, 'danger'], [`From ${M.list().name}`, () => {
          close();
          M.takeOff(g.symbol);
          go('home');
        }]]
      }));
    }
    U.dialog(close => ({
      title: `Remove ${g.name}?`,
      body: h('div', { class: 't-body-m muted' }, 'You will stop getting alerts for it.'),
      actions: [['Keep', close], ['Remove', () => {
        close();
        M.remove(g.symbol);
        go('home');
      }, 'danger']]
    }));
  }

  /** Asks for a price; the alert comes when a close crosses it, either way. */
  function levelDialog(g, frame, bars) {
    const last = bars && bars.closes.length ? bars.closes[bars.closes.length - 1] : null;
    const input = h('input', { id: 'level', type: 'text', inputmode: 'decimal', autocomplete: 'off' });
    U.dialog(close => ({
      title: `Price level (${C.tfWord(frame)} close)`,
      body: h('div', null,
        h('div', { class: 't-body-m muted' }, `You get an alert when a ${C.tfWord(frame)} close of ${g.name} goes above this price, and when it goes back below it.` +
          (last != null ? ` The latest close is ${C.levelText(last)}.` : '')),
        h('label', { class: 'field mt12' }, h('span', null, 'Price'), input, h('small', null, 'e.g. 4000'))),
      actions: [['Cancel', close], ['Add alert', () => {
        const v = Number(input.value.replace(/[,\s]/g, ''));
        if (!(Number.isFinite(v) && v > 0)) return U.toast('Type a price above 0.');
        close();
        if (!g.items.some(a => a.kind === 'level' && a.slow === v && a.tf === frame)) M.toggle(g.symbol, 1, v, frame, 'level');
      }]]
    }));
  }

  function customDialog(g, frame) {
    const digits = e => {
      e.target.value = e.target.value.replace(/\D/g, '').slice(0, 3);
    };
    const fast = h('input', { id: 'fast', type: 'text', inputmode: 'numeric', oninput: digits });
    const slow = h('input', { id: 'slow', type: 'text', inputmode: 'numeric', oninput: digits });
    U.dialog(close => ({
      title: `Custom ${C.tfWord(frame)} crossing`,
      body: h('div', null,
        h('div', { class: 't-body-m muted' }, `Both count ${C.unit(frame)}. The slow EMA must be longer than the fast one, up to 400.`),
        h('div', { class: 'hrow gap mt12', style: 'align-items:flex-start' },
          h('label', { class: 'field grow' }, h('span', null, 'Fast EMA'), fast, h('small', null, '1 = price')),
          h('label', { class: 'field grow' }, h('span', null, 'Slow EMA'), slow, h('small', null, 'e.g. 21')))),
      actions: [['Cancel', close], ['Add crossing', () => {
        const f = parseInt(fast.value, 10), s = parseInt(slow.value, 10);
        if (!(f >= 1 && s > f && s <= 400)) return U.toast('The slow EMA must be longer than the fast one, up to 400.');
        close();
        if (!g.items.some(a => a.kind === 'ema' && a.fast === f && a.slow === s && a.tf === frame)) M.toggle(g.symbol, f, s, frame);
      }]]
    }));
  }

  V.detail = symbol => {
    const g = M.allGroups().find(x => x.symbol === symbol);
    if (!g) {
      setTimeout(() => go('home'), 0);
      return h('div', { class: 'screen' });
    }
    const d = st.detail[symbol] || (st.detail[symbol] = { selected: g.items[0].id, frame: '1d' });
    const asset = g.items.find(a => a.id === d.selected) || g.items[0];
    const quote = C.quoteOf(M.barsOf(symbol));
    const bars = M.barsOf(symbol, asset.tf);
    const has = bars && bars.closes.length >= 2;
    const waiting = g.items.some(a => (M.entryOf(a) || {}).state === 'waiting');
    const derived = (EMA.catalog.derived || {})[symbol];
    const cat = EMA.catalog;
    const kids = [];

    if (quote) kids.push(priceHeader(quote, symbol));
    if (derived) kids.push(h('div', { class: 't-body-s muted', style: 'margin-bottom:12px' }, derived.note));
    if (M.settings.details) kids.push(daySummary(M.barsOf(symbol)));
    // The chart's timeframe: the chosen crossing's, unless another one is picked to look at.
    const view = d.view || asset.tf;
    const onChart = view === asset.tf ? asset
      : g.items.find(a => a.tf === view && a.kind === 'ema') || g.items.find(a => a.tf === view)
      || C.asset({ id: 'view', name: g.name, symbol, fast: 50, slow: 200, tf: view });
    const viewBars = M.barsOf(symbol, view);
    const viewState = M.viewState(symbol, view);
    if (!M.watched(symbol, view)) M.loadView(symbol, view);
    kids.push(h('div', { style: 'margin-bottom:8px' }, U.seg(cat.frames, view, tf => {
      d.view = tf;
      EMA.draw();
    })));
    if (viewBars && viewBars.closes.length >= 2) {
      const key = symbol + '|' + view;
      kids.push(EMA.chart(viewBars, onChart, st.charts[key] || (st.charts[key] = {})));
      if (onChart.id === 'view') kids.push(h('div', { class: 't-body-s muted mt8' }, `No ${C.tfWord(view)} crossing is watched on ${g.name}, so the chart shows EMA 50 / 200 and you get no alerts from it.`));
    } else if (waiting) {
      kids.push(U.card(null, U.empty('Not trading yet', `No prices exist for ${symbol}. You'll get an alert on its first trading day, and the chart starts then.`)));
    } else if (viewState && viewState.failed) {
      kids.push(U.card(null, U.empty(`Couldn't load ${C.tfWord(view)} prices`, 'Check your connection, then pick the timeframe again.')));
    } else {
      kids.push(U.card(null, U.empty(`Loading ${C.tfWord(view)} prices…`, M.watched(symbol, view) ? 'If nothing appears, go back and pull down on the watchlist to refresh.' : 'This takes a moment the first time.')));
    }

    kids.push(h('div', { class: 'section' }, 'Crossings you are alerted on'),
      h('div', { class: 'list tight' }, g.items.map(a => crossingRow(a, M.entryOf(a), a.id === asset.id, g.items.length > 1, () => {
        d.selected = a.id;
        d.view = null; // the chart follows the crossing picked
        EMA.draw();
      }))));
    if (has) kids.push(trackRecord(bars, asset));

    kids.push(h('div', { class: 'section' }, 'On watchlists'),
      h('div', { class: 'wrapflow' }, M.lists.map(l => U.chip(l.name, l.symbols.includes(symbol), () => {
        if (!l.symbols.includes(symbol)) M.add(g.name, symbol, l.id);
        else if (!M.takeOff(symbol, l.id)) U.toast('Keep it on at least one watchlist, or remove the asset.');
      })), U.chip('New watchlist', false, () => listNameDialog(null), 'add')),
      h('div', { class: 't-body-s muted mt8' }, 'Tap a watchlist to put this asset on it or take it off. Alerts come once, whichever lists it is on.'));

    const mine = g.items.filter(a => a.tf === d.frame && a.kind === 'ema');
    const shown = cat.presets.concat(mine.map(a => [a.fast, a.slow]).filter(p => !cat.presets.some(q => q[0] === p[0] && q[1] === p[1])));
    kids.push(h('div', { class: 'section' }, 'Add or remove crossings'),
      U.seg(cat.frames, d.frame, frame => {
        d.frame = frame;
        EMA.draw();
      }),
      h('div', { class: 'wrapflow mt8' },
        shown.map(p => U.chip(C.pairLabel(p[0], p[1]), mine.some(a => a.fast === p[0] && a.slow === p[1]), () => M.toggle(symbol, p[0], p[1], d.frame))),
        U.chip('Custom', false, () => customDialog(g, d.frame), 'add')),
      h('div', { class: 'wrapflow mt8' }, (cat.smaPresets || []).map(([lo, hi]) => U.chip(C.pairLabel(lo, hi, '1d', 'sma'),
        g.items.some(a => a.tf === d.frame && a.kind === 'sma' && a.fast === lo && a.slow === hi), () => M.toggle(symbol, lo, hi, d.frame, 'sma')))),
      h('div', { class: 'wrapflow mt8' }, cat.indicators.map(([kind, lo, hi]) => U.chip(kind === 'rsi' ? `RSI ${lo} / ${hi}` : `MACD ${lo} / ${hi}`,
        g.items.some(a => a.tf === d.frame && a.kind === kind && a.fast === lo && a.slow === hi), () => M.toggle(symbol, lo, hi, d.frame, kind)))),
      h('div', { class: 'wrapflow mt8' },
        g.items.filter(a => a.tf === d.frame && a.kind === 'level').map(a => U.chip(`Price level ${C.levelText(a.slow)}`, true, () => M.toggle(symbol, 1, a.slow, d.frame, 'level'))),
        U.chip('Price level', false, () => levelDialog(g, d.frame, bars), 'add')),
      h('div', { class: 't-body-s muted mt8' }, 'SMA uses simple averages, which many charts mean by golden cross; their dates differ from the EMA ones. ' +
        'RSI alerts when the 14-bar RSI rises above 70 or falls below 30. MACD alerts when the MACD line crosses its signal line. ' +
        'A price level alerts when the close goes from one side of the price you set to the other, up or down.'),
      h('div', { class: 't-body-s muted mt8' }, d.frame === '1wk' ? "Weekly crossings use each week's final close. They are slower and give fewer false signals."
        : d.frame === '1h' ? 'Hourly crossings use each finished hour of regular trading, and are checked about once an hour.'
          : 'EMA 50 / 200 is the classic golden cross and death cross. "Price / EMA" alerts when the closing price itself crosses that average.'));

    if (has) {
      const crosses = C.crosses(asset, bars.closes);
      kids.push(h('div', { class: 'section' }, `Past crossings · ${C.assetLabel(asset)}`),
        U.card({ style: 'padding:6px 16px' },
          crosses.length ? null : h('div', { class: 't-body-m muted', style: 'padding:10px 0' }, 'No crossing in the price history available.'),
          crosses.slice(-8).reverse().map(c => h('div', { class: 'hrow', style: 'padding:10px 0' },
            h('div', { class: C.tone(asset, c.up), style: 'width:24px;font-weight:700' }, c.up ? '↑' : '↓'),
            h('div', { class: 'grow' }, h('div', { class: 't-body-m' }, C.eventWord(asset, c.up)), h('div', { class: 't-body-s muted' }, C.barDate(bars.dates[c.index], asset.tf))),
            h('div', { class: 't-body-m', style: 'font-weight:500' }, C.money(bars.closes[c.index]))))));
    }
    return h('div', { class: 'screen' },
      U.subTop(g.name, () => go('home'), g.symbol, [U.iconBtn('move', 'Move to another watchlist', () => moveDialog(g)), U.iconBtn('edit', 'Rename', () => renameDialog(g)), U.iconBtn('delete', 'Remove asset', () => removeDialog(g))]),
      h('div', { class: 'body end', style: 'padding-bottom:calc(32px + var(--ibx))', 'data-keep': 'd:' + symbol }, kids));
  };

  // --- choosing the assets of a home-screen widget ---
  V.widget = () => {
    const info = host.info.widgetSetup;
    const single = info.kind === 'one';
    const assets = M.allGroups();
    if (!st.widget) {
      const saved = S.widgetSymbols(info.id).filter(s => assets.some(g => g.symbol === s));
      st.widget = new Set(single ? (saved.length ? saved.slice(0, 1) : assets.slice(0, 1).map(g => g.symbol)) : saved);
    }
    const chosen = st.widget;
    const tick = (on, round) => h('div', { class: 'check' + (round ? ' round' : '') + (on ? ' on' : '') }, on && !round ? U.icon('check', 16) : null);
    const line = (title, sub, on, onClick) => h('div', { class: 'row', role: 'button', onclick: onClick }, tick(on, single),
      h('div', { class: 'grow' }, h('div', { class: 't-body-l one-line', style: 'font-weight:500' }, title), h('div', { class: 't-body-m muted one-line' }, sub)));
    const rows = [];
    if (!single) {
      rows.push(line('Every asset', 'Every watchlist, following them as they change', chosen.size === 0, () => {
        chosen.clear();
        EMA.draw();
      }));
    }
    if (!assets.length) rows.push(h('div', { class: 't-body-m muted', style: 'padding:16px' }, 'Your watchlist is empty. Open the app to add assets.'));
    for (const g of assets) {
      rows.push(line(g.name, g.symbol, chosen.has(g.symbol), () => {
        if (single) {
          chosen.clear();
          chosen.add(g.symbol);
        } else if (chosen.has(g.symbol)) chosen.delete(g.symbol); else chosen.add(g.symbol);
        EMA.draw();
      }));
    }
    return h('div', { class: 'screen' },
      h('div', { class: 'top' }, h('div', { class: 'titles' }, h('div', { class: 't-title-l' }, single ? 'Choose an asset' : 'Choose assets'))),
      h('div', { class: 't-body-m muted', style: 'padding:8px 16px' }, single ? 'This widget shows one asset.' : 'This widget shows only the assets you tick. Each widget keeps its own list.'),
      h('div', { class: 'body', style: 'padding:0 0 16px', 'data-keep': 'widget' }, rows),
      h('div', { style: 'padding:16px 16px calc(16px + var(--ibx))' }, h('button', {
        class: 'btn', style: 'width:100%', disabled: single && chosen.size === 0, onclick: () => {
          S.setWidgetSymbols(info.id, assets.map(g => g.symbol).filter(s => chosen.has(s)));
          K.widgets();
          host.finish(true);
        }
      }, 'Done')));
  };

  EMA.screens = V;
})(window.EMA);
