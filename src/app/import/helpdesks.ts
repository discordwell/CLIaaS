/** Where the export is found in each helpdesk today. */
export const HELPDESKS: Array<{ name: string; how: string; url: string }> = [
  { name: 'Zendesk', how: 'Admin Center > Account > Tools > Reports > Export, as JSON. A view as CSV works too, without the conversations.', url: 'https://support.zendesk.com/hc/en-us/articles/4408886165402' },
  { name: 'Freshdesk', how: 'Admin > Account > Account details > Export data.', url: 'https://support.freshdesk.com/support/solutions/articles/225487' },
  { name: 'Intercom', how: 'Settings > Data > Imports & exports > Export data, for whole conversations.', url: 'https://www.intercom.com/help/en/articles/7029721-export-conversations-data-to-cloud-storage' },
  { name: 'Help Scout', how: 'Reports > Export gives the list. Whole conversations come from its API.', url: 'https://docs.helpscout.com/article/849-export-reporting-data' },
  { name: 'Gorgias', how: 'Open a view, tick the tickets, then ⋮ > Export tickets.', url: 'https://docs.gorgias.com/en-US/export-tickets-404844' },
  { name: 'Front', how: 'Analytics > a report > ⋮ > Export data > Messages.', url: 'https://help.front.com/en/articles/2093' },
];
