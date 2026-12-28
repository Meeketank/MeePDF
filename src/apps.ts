/** The MeeApps family. Set live: true once an app answers at its address. */
export type MeeApp = { id: string; name: string; blurb: string; url: string; live: boolean };
export const MEE_APPS: MeeApp[] = [
  { id: 'meebi', name: 'MeeBI', blurb: 'Spreadsheets and dashboards', url: 'https://meebi.meeket.in', live: true },
  { id: 'meeforms', name: 'MeeForms', blurb: 'Forms and surveys', url: 'https://meeforms.meeket.in', live: true },
  { id: 'meesite', name: 'MeeSite', blurb: 'Websites', url: 'https://meesite.meeket.in', live: true },
  { id: 'meecut', name: 'MeeCut', blurb: 'Video editor', url: 'https://meecut.meeket.in', live: true },
  { id: 'meepdf', name: 'MeePDF', blurb: 'PDF tools', url: 'https://meepdf.meeket.in', live: true },
  { id: 'meebg', name: 'MeeBG', blurb: 'Background remover', url: 'https://meebg.meeket.in', live: true },
  { id: 'meedwell', name: 'MeeDwell', blurb: 'Home design studio', url: 'https://meedwell.meeket.in', live: true },
  { id: 'meepic', name: 'MeePic', blurb: 'Photo editor', url: 'https://meepic.meeket.in', live: true },
  { id: 'meedoc', name: 'MeeDoc', blurb: 'Documents', url: 'https://meedoc.meeket.in', live: true },
  { id: 'meeslide', name: 'MeeSlide', blurb: 'Presentations', url: 'https://meeslide.meeket.in', live: true },
  { id: 'meedraw', name: 'MeeDraw', blurb: 'Diagrams and 3D', url: 'https://meedraw.meeket.in', live: true },
];
export const MAKER = { name: 'Meeket Tank', url: 'https://linkedin.com/in/meeketank' };
