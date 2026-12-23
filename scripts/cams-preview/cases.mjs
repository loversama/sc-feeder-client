/** Every data case of the body cams: [name, query]. Used for the sheets and by the layout test. */
const foot = 'only=Quillon,Brack&open=Quillon';
const ship = 'open=Halden';
export const CASES = [
  ['foot-cam-gear3-env-events12', `${foot}&gear=3&env=1&events=12`],
  ['foot-held', `${foot}&held=1&gear=3&env=1&events=12`],
  ['wall-2-held', 'only=Quillon,Brack&held=1&gear=2'],
  ['foot-gear3-env-events12', `${foot}&cams=0&gear=3&env=1&events=12`],
  ['foot-gear1-events3', `${foot}&cams=0&gear=1&events=3`],
  ['foot-gear0-events0', `${foot}&cams=0&gear=0&events=0`],
  ['foot-nogear-events3', `${foot}&cams=0&events=3`],
  ['foot-gear2-vitals-part', `${foot}&cams=0&gear=2&vitals=part`],
  ['foot-gear2-vitals-none', `${foot}&cams=0&gear=2&vitals=none`],
  ['foot-nogear-vitals-none-events0', `${foot}&cams=0&vitals=none&events=0`],
  ['foot-injured', `${foot}&cams=0&gear=3&hurt=1&events=3`],
  ['foot-nosignal', `${foot}&cams=0&gear=2&lost=1&events=3`],
  ['ship-crew1-events0', `${ship}&crew=1&cams=0&events=0`],
  ['ship-crew3-contract', `${ship}&crew=3&contract=1&events=3`],
  ['ship-crew6-events12', `${ship}&crew=6&events=12`],
  ['wall-2', 'only=Quillon,Brack&gear=2'],
  ['wall-5', 'only=Halden,Marrow,Tansy%20Ode,Quillon,Brack&gear=2'],
  ['wall-low-row', 'n=12&gear=2'],
  ['wall-crew6', 'crew=6'],
  ['wall-jump', 'state=jump&only=Halden,Marrow,Tansy%20Ode,Quillon,Brack&gear=2'],
  ['ship-jump', 'state=jump&open=Halden'],
  ['ship-jump-job', 'state=jump&open=Halden&contract=1'],
];
