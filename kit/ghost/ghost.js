/* knockGhost: visible replay of a one-switch path. Plain JS, no imports. */
(function () {
  var PAUSE_MS = 900;
  var HOLD_MS = 2500;

  function sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function keyInit(key) {
    var k = key === 'Space' ? ' ' : key;
    var code = k === ' ' ? 'Space' : k;
    return { key: k, code: code, bubbles: true, cancelable: true };
  }

  function ensureUi() {
    var box = document.getElementById('knock-ghost-box');
    var label = document.getElementById('knock-ghost-label');
    if (!box) {
      box = document.createElement('div');
      box.id = 'knock-ghost-box';
      box.style.cssText = 'position:fixed;z-index:2147483646;pointer-events:none;' +
        'border:4px solid #ff7a00;border-radius:6px;box-shadow:0 0 0 4px rgba(255,122,0,.35);' +
        'transition:all .25s ease;display:none;';
      document.body.appendChild(box);
    }
    if (!label) {
      label = document.createElement('div');
      label.id = 'knock-ghost-label';
      label.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;left:50%;' +
        'top:12px;transform:translateX(-50%);padding:8px 14px;border-radius:8px;' +
        'background:#1b1b1b;color:#fff;font:600 16px/1.3 system-ui,sans-serif;' +
        'box-shadow:0 2px 8px rgba(0,0,0,.5);max-width:90vw;';
      document.body.appendChild(label);
    }
    return { box: box, label: label };
  }

  function show(ui, el, text, color) {
    ui.label.textContent = text;
    ui.label.style.background = color || '#1b1b1b';
    if (!el) { ui.box.style.display = 'none'; return; }
    var r = el.getBoundingClientRect();
    ui.box.style.display = 'block';
    ui.box.style.borderColor = color || '#ff7a00';
    ui.box.style.left = (r.left - 4) + 'px';
    ui.box.style.top = (r.top - 4) + 'px';
    ui.box.style.width = r.width + 'px';
    ui.box.style.height = r.height + 'px';
  }

  function find(selector) {
    try { return document.querySelector(selector); } catch (e) { return null; }
  }

  function press(el, key) {
    var init = keyInit(key);
    var target = el || document.body;
    if (el && key === 'Tab' && typeof el.focus === 'function') el.focus();
    var down = new KeyboardEvent('keydown', init);
    var notCancelled = target.dispatchEvent(down);
    target.dispatchEvent(new KeyboardEvent('keyup', init));
    if (notCancelled && el && (key === 'Enter' || key === ' ' || key === 'Space') &&
        typeof el.click === 'function') {
      el.click();
    }
  }

  async function replay(switchPath, selector) {
    var steps = Array.isArray(switchPath) ? switchPath : [];
    var ui = ensureUi();
    for (var i = 0; i < steps.length; i++) {
      var step = steps[i];
      var el = find(step.selector);
      if (el) {
        if (el.scrollIntoView) el.scrollIntoView({ block: 'center', inline: 'center' });
        if (typeof el.focus === 'function') el.focus({ preventScroll: true });
      }
      var keyName = step.key === ' ' ? 'Space' : step.key;
      show(ui, el, 'Step ' + (i + 1) + '/' + steps.length + ': ' + keyName + ' on ' + step.selector +
        (el ? '' : ' (not found)'));
      await sleep(PAUSE_MS);
      press(el, step.key);
      await sleep(PAUSE_MS);
    }
    var failing = selector ? find(selector) : null;
    if (failing && failing.scrollIntoView) failing.scrollIntoView({ block: 'center', inline: 'center' });
    show(ui, failing, 'FAILS HERE: ' + (selector || 'no selector') +
      (selector && !failing ? ' (not found)' : ''), '#d32f2f');
    await sleep(HOLD_MS);
    return { steps: steps.length, found: !!failing };
  }

  window.knockGhost = { replay: replay };
})();
