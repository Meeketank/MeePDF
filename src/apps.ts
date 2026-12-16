/** The MeeApps family. Add the real address and set live: true when an app is published. */
export type MeeApp = { id: string; name: string; blurb: string; url: string; live: boolean };
export const MEE_APPS: MeeApp[] = [
  { id: 'meebi', name: 'MeeBI', blurb: 'Spreadsheets and dashboards', url: 'https://meebi.meeket.in', live: true },
  { id: 'meeforms', name: 'MeeForms', blurb: 'Forms and surveys', url: 'https://meeforms.meeket.in', live: true },
  { id: 'meesite', name: 'MeeSite', blurb: 'Websites', url: 'https://meesite.meeket.in', live: true },
  { id: 'meeve', name: 'MeeVE', blurb: 'Video editor', url: 'https://meeve.meeket.in', live: false }, // placeholder until published
  { id: 'meepdf', name: 'MeePDF', blurb: 'PDF tools', url: 'https://meepdf.meeket.in', live: false }, // placeholder until published
  { id: 'meebg', name: 'MeeBG', blurb: 'Background remover', url: 'https://meebg.meeket.in', live: false }, // placeholder until published
];
export const MAKER = { name: 'Meeket Tank', url: 'https://linkedin.com/in/meeketank' };
