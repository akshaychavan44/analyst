import {icons} from '../brand-icons.js';

// Who AskSheet helps and how. These are use cases, not customer quotes.
const card=(icon,meta,title,quote,tags)=>({image:icons[icon].soft,large:icons[icon].soft,meta,title,quote,tags});

export default [
  card('FileSpreadsheet','For MIS executives','The daily report, done before your coffee','Upload the day’s Excel files, let AskSheet clean them, and send the same report format to management every morning without rebuilding it by hand.',['Daily sales report','Auto-clean','Excel export']),
  card('ChartColumn','For sales operations','Know which region is behind, today','Ask “Which region is below target this month?” and get the table and chart straight away, then save it to the dashboard so it stays current.',['Target vs achievement','Region-wise summary','Dashboard']),
  card('TableProperties','For finance and accounts','Month-end numbers without the copy-paste','Combine branch files into one table, spot duplicates and wrong entries with the data check, and download a clean Excel or PDF for review.',['Monthly MIS pack','Combine files','Data check']),
  card('Contact','For HR and admin','Employee and customer records in one place','Keep records checked when they are saved and searchable later, then ask questions about them like any other data.',['Records','Attendance summary','Search']),
  card('Bell','For business owners','Hear about problems before they grow','Set an alert when collections fall or stock runs low, and get a scheduled email with the numbers that matter.',['Alerts','Scheduled emails','Pending collections']),
];
