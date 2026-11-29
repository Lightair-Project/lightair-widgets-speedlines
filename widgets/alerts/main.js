// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Speedlines' theme and helpers, shared by every widget in the pack.
var SX = (function () {
  var root = document.documentElement;
  function lum(hex) {
    var c = [1, 3, 5].map(function (i) { return parseInt(hex.substr(i, 2), 16) / 255; });
    var f = function (v) { return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  }
  function theme(f) {
    var a = String(f.accent || '').trim();
    if (!/^#[0-9a-f]{6}$/i.test(a)) a = '#FF2E4D';
    root.style.setProperty('--ac', a);
    root.style.setProperty('--ai', lum(a) > 0.2 ? '#000' : '#fff');
    root.style.setProperty('--ts', String(Math.max(100, +f.textSize || 100) / 100));
    root.style.setProperty('--po', String((f.plateOpacity == null ? 100 : +f.plateOpacity) / 100));
  }
  Kit.onFields(theme);

  // a name's colour on the black name tags, the same for the same name
  var NAMES = ['#6FE3FF', '#C9A6FF', '#FFD84D', '#9DFF8A', '#FF7A93'];
  function nameColour(n) {
    var h = 0;
    for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
    return NAMES[h % NAMES.length];
  }
  // a recent-events row: the kind code and the amount beside it
  function row(e) {
    var k = Kit.kind(e), a = Kit.amount(e);
    switch (k) {
      case 'follow': return ['Follow', ''];
      case 'sub': { var m = /(\d+)/.exec(a); return ['Sub', m ? m[1] + ' mo' : '']; }
      case 'paid': return ['Gift', a];
      case 'cheer': return ['Bits', (e.paid ? e.paid.amount : '') + ''];
      case 'raid': return ['Raid', String(e.kind.viewers || 0)];
      case 'redeem': return ['Redeem', ''];
      default: return ['', ''];
    }
  }
  return { nameColour: nameColour, row: row };
})();

// Speedlines alerts: a slanted full-panel cut-in with speed lines bursting from the impact word,
// a screentone corner and a black name bar. It cuts in from the chosen side and slides back out.
var al = document.getElementById('al'), im = document.getElementById('im');
var DIR = { left: ['-130%', '0', '34%'], right: ['130%', '0', '66%'], top: ['0', '-160%', '40%'] };
function setLook(f) {
  var d = f.tone == null ? 5 : +f.tone, c = DIR[f.cutin] || DIR.left, r = document.documentElement.style;
  r.setProperty('--tg', (d > 0 ? Math.round(26 - d * 1.8) : 16) + 'px');
  r.setProperty('--td', (d * 0.45 + 1.2).toFixed(1) + 'px');
  r.setProperty('--to', d > 0 ? '1' : '0');
  r.setProperty('--fx0', c[0]); r.setProperty('--fy0', c[1]); r.setProperty('--fx', c[2]);
}
Kit.onFields(setLook);
function fit() {
  im.style.fontSize = '';
  var max = 880, w = im.scrollWidth;
  if (w > max) im.style.fontSize = 'calc(176px * var(--ts, 1) * ' + (max / w).toFixed(3) + ')';
}
function words(e, k, f) {
  var a = Kit.amount(e), msg = f.showMessage !== false && e.text && k !== 'redeem' && k !== 'raid' ? Kit.message(e, '1.1em') : '';
  var reward = String(e.headline || e.text || '');
  switch (k) {
    case 'follow': return ['Follow!', 'joined the squad'];
    case 'sub': return ['Sub!', msg || (a ? a + ' strong' : 'welcome to the dojo')];
    case 'paid': return [a.replace(/\.00$/, '') + '!', msg || 'for the dojo fund'];
    case 'cheer': return [a + '!', msg || 'unleash it!'];
    case 'raid': return ['Raid!', (e.kind.viewers || 0) + ' viewers'];
    default: return [(reward.split(/\s+/)[0] || 'Redeem').replace(/[!?.,]+$/, '') + '!', 'redeemed ' + Kit.esc(reward)];
  }
}
Kit.alerts({
  outMs: 280,
  show: function (e, k, f) {
    var w = words(e, k, f);
    document.getElementById('kk').textContent = f[k + 'Text'] || k;
    im.textContent = w[0];
    document.getElementById('n').textContent = Kit.name(e);
    document.getElementById('s').innerHTML = w[1];
    setLook(f);
    al.className = 'al';
    fit();
    void al.offsetWidth;
    al.classList.add('on');
  },
  hide: function () { al.classList.remove('on'); al.classList.add('out'); }
});
