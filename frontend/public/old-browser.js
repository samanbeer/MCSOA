// Only browsers without support for modules run this, see old-browsers.ts
(function () {
  var css = document.currentScript.getAttribute('data-css');
  document.write('<link rel="stylesheet" href="' + css + '">');

  // Such a browser ignores these styles, but keeps what React wrote to them as plain properties
  function fix(el) {
    var style = el.style;
    if (!style) return;
    if (style.placeItems) {
      style.display = 'flex';
      style.alignItems = 'center';
      style.justifyContent = 'center';
    }
    var columns = style.gridTemplateColumns;
    if (columns) {
      var count = /repeat\((\d+),/.exec(columns);
      var width = /min\(100%, (\d+px)\)/.exec(columns);
      style.display = 'flex';
      style.flexWrap = 'wrap';
      each(el, function (child) {
        child.style.flex = '1 1 ' + (count ? Math.floor(100 / count[1]) - 4 + '%' : width ? width[1] : '100%');
        child.style.minWidth = '0';
      });
    }
    if (!style.gap) return;
    var now = getComputedStyle(el);
    if (now.display.indexOf('flex') === -1) return;
    var gap = String(style.gap).split(' ')[0];
    if (/^\d+$/.test(gap)) gap += 'px';
    var column = now.flexDirection.indexOf('column') === 0;
    if (!column && el.children.length === 1 && el.textContent && el.firstChild === el.children[0]) {
      // An icon followed by plain text
      if (el.firstChild.nodeName.toLowerCase() === 'svg') el.firstChild.style.marginRight = gap;
      return;
    }
    each(el, function (child, i) {
      var own = child.style;
      if (now.flexWrap === 'wrap') {
        if (!own.margin) own.margin = 'calc(' + gap + ' / 2)';
      } else if (i > 0) {
        var side = column ? 'marginTop' : 'marginLeft';
        if (!own[side]) own[side] = gap;
      }
    });
  }

  function each(el, run) {
    for (var i = 0; i < el.children.length; i++) if (el.children[i].style) run(el.children[i], i);
  }

  function fixAll(el) {
    if (el.nodeType !== 1) return;
    fix(el);
    var inside = el.querySelectorAll('[style], [class]');
    for (var i = 0; i < inside.length; i++) fix(inside[i]);
  }

  new MutationObserver(function (changes) {
    changes.forEach(function (change) {
      if (!change.addedNodes.length) return;
      fix(change.target);
      for (var i = 0; i < change.addedNodes.length; i++) fixAll(change.addedNodes[i]);
    });
  }).observe(document, { childList: true, subtree: true });
})();
