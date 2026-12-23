// The layout viewport can include space underneath mobile browser bars.
// Use one pair of CSS pixel dimensions for the canvas, overlays and HUD.
export function visibleSize(win) {
  const view=win.visualViewport;
  return {
    width:Math.round(view?.width || win.innerWidth),
    height:Math.round(view?.height || win.innerHeight)
  };
}

export function watchViewport(win,body) {
  let lastWidth,lastHeight,wasTouch,timer;
  function measure() {
    const touch=body.classList.contains('touch');
    const {width,height}=visibleSize(win);
    if(!width || !height || (touch===wasTouch && width===lastWidth && height===lastHeight))return;
    const changed=touch || wasTouch;
    wasTouch=touch;
    lastWidth=width;
    lastHeight=height;
    if(!changed)return;
    body.style.setProperty('--w',width+'px');
    body.style.setProperty('--h',height+'px');
    body.classList.toggle('portrait',height>=width);
    body.classList.toggle('compact',height<=350 || width<=650);
    body.classList.toggle('narrow',width<=760);
    body.classList.toggle('shallow',height<270);
    win.dispatchEvent(new Event('gameviewport'));
  }
  function refresh() {
    measure();
    // Safari can deliver the first event with the old dimensions. Recheck
    // after the toolbar/rotation animation, even if no second event arrives.
    clearTimeout(timer);
    timer=setTimeout(measure,350);
  }
  for(const event of ['resize','orientationchange','pageshow'])win.addEventListener(event,refresh);
  win.visualViewport?.addEventListener('resize',refresh);
  win.visualViewport?.addEventListener('scroll',refresh);
  return refresh;
}
