/**
 * What the words of a mail are about, without a model: every thing a helpdesk is
 * asked about, with its everyday names in English and German. A question and an
 * article that say the same thing in other words, or in the other language, meet here.
 */

export const words = (text: string): string[] =>
  text.toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/\p{M}/gu, '').replace(/[’']/g, '').match(/[a-z0-9]+/g) ?? [];

/**
 * Names of the same thing. German ones follow after the bar: `*` stands for any
 * letters, because German puts words together.
 */
const THINGS: Record<string, string> = {
  // people
  staff: 'user colleague teammate employee staff coworker worker mechanic technician apprentice trainee crew guy team_member new_hire helper | kolleg* *mitarbeit* angestellt* mechaniker* lehrling* azubi* benutzer* nutzer* aushilf*',
  customer: 'customer client guest buyer | *kund*',
  owner: 'owner boss proprietor account_holder | *inhaber* besitzer* chef* eigentumer*',
  bookkeeper: 'bookkeeper accountant accounting bookkeeping tax_advisor tax_adviser | *buchhalt* *steuerberat*',
  support: 'support helpdesk hotline reach_you reach_somebody contact_you get_hold_of are_you_there you_there your_office you_open can_call call_you phone_number ring_you | support* hotline* erreichbar* erreich* kontakt* sprechzeit* telefonisch anrufen',
  // getting in
  login: 'login log_in logged_in logging_in log_on sign_in signin access get_in let_in get_into cant_get_in locked_out | zugang* *anmeld* einlogg* login* zugriff* reinkomm* ausgesperrt*',
  password: 'password passwort passcode pw | *passwor* *kennwor*',
  forgot: 'forgot forget forgotten cant_remember dont_remember | vergess* vergiss* weiss_nicht_mehr',
  code: 'code digit authenticator | *code* *stellig* ziffer*',
  twostep: '2fa two_step 2_step two_factor 2_factor authenticator digit_code digit_number 6_digit security_code | *zweifaktor* zwei_faktor zweistufig* *stellig*',
  invite: 'invite invitation hire join start_on onboard give_him_a_login give_her_a_login own_login get_a_login new_colleague new_mechanic new_employee into_the_system add_a_colleague add_a_user add_an_employee add_a_teammate add_a_mechanic add_someone add_somebody add_another_user add_another_person add_my_colleague add_people | *einlad* lade_ein fangt fang_an anfang* eigenen_zugang neuer_kollege neuen_kollegen neue_kollegin neuer_mitarbeiter neuen_mitarbeiter neue_mitarbeiterin einen_kollegen eine_kollegin mitarbeiter_anleg* kollegen_anleg* kollegen_hinzufug* mitarbeiter_hinzufug* benutzer_anleg*',
  role: 'role permission access_rights allowed_to may_see can_see should_see not_see only_see give_her_more give_him_more more_rights | *rolle* berechtig* rechte darf_sehen nicht_sehen',
  handover: 'hand_over hand_the_keys taking_over_from is_taking_over ownership new_owner sold_the sell_the sell_my selling take_over_the | ubergeb* ubergab* ubertrag* verkauf* neuer_inhaber neue_inhaber* neuen_inhaber*',
  // money
  price: 'price cost fee expensive cheap how_much charge pay_extra pay_more extra_money pay | *preis* *kost* teuer* gebuhr* gunstig* wie_viel zahl* aufpreis*',
  payment: 'payment pay paid paying charge debit | *zahlung* *zahl* bezahl* abbuch* abgebucht* eingezogen*',
  plan: 'plan subscription package tier membership contract | *tarif* *abo* vertrag* mitgliedschaft*',
  invoice: 'invoice bill receipt billing | *rechnung* *beleg* quittung*',
  vat: 'vat tax_number tax_id tax_no | ust* *mwst* *umsatzsteuer* *mehrwertsteuer* *steuernummer*',
  card: 'card credit_card debit_card | *karte*',
  failed: 'fail failed declined bounced not_go_through didnt_go_through couldnt_charge | fehlgeschlag* abgelehnt* geplatzt* nicht_abgebucht',
  refund: 'refund reimburse reimbursement money_back give_back pay_back get_back paid_back return_the_money back_in_full | *erstatt* *ruckzahl* zuruckzahl* geld_zuruck etwas_zuruck was_zuruck zuruckbekomm* zuruckgeb* zuruckhol*',
  deposit: 'deposit prepayment up_front upfront in_advance down_payment prepay something_down | *anzahl* kaution* vorkasse* vorauszahl* im_voraus',
  noshow: 'no_show noshow not_show_up dont_show_up doesnt_show_up didnt_show_up never_show_up never_showed_up not_turn_up dont_turn_up didnt_turn_up never_turned_up never_turn_up never_came never_come didnt_come dont_come doesnt_come nobody_come nobody_came not_come stood_me_up just_dont | nicht_erschein* nicht_erschien* nicht_auftauch* nicht_gekommen nicht_kommen einfach_nicht kommen_nicht kommt_nicht tauchen_nicht',
  payout: 'payout pay_out paid_out get_the_money my_bank_account our_bank_account | *auszahl* ausgezahl* uberwies*',
  trial: 'trial free try_out try_it try_first test_it free_month test_phase | *testphase* *testen* ausprobier* *probe*',
  free: 'free without_paying for_nothing | kostenlos* gratis* umsonst',
  year: 'year yearly annual annually | *jahr*',
  month: 'month monthly | *monat*',
  twice: 'twice double duplicate doubled doubles two_times again_and_again second_time | *doppelt* zweimal dopplung*',
  creditnote: 'credit_note | gutschrift*',
  // changing an account
  cancel: 'cancel terminate quit unsubscribe cancellation leave_you leave_spokeday get_out_of stop_paying give_notice end_my end_our stop_my_plan stop_my_subscription stop_our stop_the_subscription stop_using dont_need_it | *kundig* storn* absag* abgesagt* aussteig* beend* raus wieder_raus aufhor* abbestell*',
  pause: 'pause freeze hibernate suspend put_on_hold on_hold take_a_break dormant | *pausier* *pause* ruhen ruhend* stilllegen stillleg* einfrier* aussetz*',
  season: 'season seasonal winter winter_break | saison* *winter*',
  bigger: 'bigger upgrade larger higher_plan | grosser* hoher* upgrade*',
  smaller: 'smaller downgrade lower_plan | kleiner* niedriger* downgrade*',
  // bookings
  booking: 'booking appointment reservation book slot | *termin* *buchung* buch buche* buchen gebucht* reservier*',
  bookingpage: 'booking_page booking_site online_booking book_online booking_form | *buchungsseite* onlinebuchung* online_buch*',
  calendar: 'calendar diary agenda planner schedule | *kalender*',
  closed: 'close closed closing closure holiday vacation day_off days_off time_off shut block_the_calendar block_the_days block_these_days block_off block_two_weeks block_a_week stop_people stop_customers from_booking christmas easter away_for | *urlaub* *ferien* *feiertag* *schliess* *geschlossen* sperre* sperren zumach* haben_zu zu_haben zu_ist wir_zu wochen_zu tage_zu woche_zu weihnacht* ostern frei_haben freie_tage',
  away: 'away sick ill absent off_sick on_leave day_off days_off not_in parental_leave | krank* abwesend* ausfall* fallt_aus nicht_da',
  block: 'block stop_people stop_customers stop_them nobody_can_book cant_book no_bookings | *sperr* blockier* nicht_buch* niemand_buch*',
  openhours: 'you_open we_are_open shop_open store_open open_on open_today open_tomorrow closed_on you_closed you_close now_open open_at opens_at we_open open_from closing_time opening_hours opening_times business_hours shop_hours working_week normal_week | *offnungszeit* geoffnet offen offen_haben offnen_wir wir_offnen machen_erst macht_erst',
  specialday: 'special_day one_sunday one_saturday open_on open_late exceptionally extra_day just_this_once | ausnahmsweise sondertag* verkaufsoffen* ausserplanmassig*',
  limit: 'limit maximum max at_most no_more_than too_many per_day a_day stop_taking no_room handle drown swamped overrun up_to | *begrenz* hochst* *maxim* *limit* beschrank* zu_viele pro_tag am_tag mehr_als',
  dropoff: 'drop_off drop_offs drop_their dropped_off bring_in leave_here leave_their hand_in all_day whole_day | abgeb* abgegeb* vorbeibring* annahm* ganzen_tag abstell*',
  move: 'move reschedule postpone shift another_day new_day different_day other_day | *verschieb* verleg* umbuch* anderen_tag neuen_tag',
  already: 'already existing | schon bereits bestehend* vorhanden*',
  service: 'service repair kind_of_work what_we_offer | *leistung* *service* *reparatur*',
  duration: 'duration how_long length take_longer takes_longer whole_afternoon | *dauer* wie_lange lange',
  question: 'extra_question ask_them ask_customers_for_their frame_number | abfrag* rahmennummer*',
  hidden: 'hide hidden not_visible invisible only_we_can not_show_on internal | versteck* verberg* ausblend* unsichtbar* nur_intern',
  // messages
  reminder: 'reminder remind | *erinner*',
  text: 'text sms message text_message | sms* *nachricht*',
  email: 'email mail e_mail | *mail*',
  night: 'night overnight at_night middle_of_the_night evening late_at wake wake_up in_the_morning early | nacht* abends abend*',
  sender: 'sender sender_name our_name shop_name who_it_is_from unknown_number | absend* unbekannte_nummer',
  countrycode: 'country_code prefix foreign_number | vorwahl* landervorwahl*',
  limitspend: 'spend monthly_limit budget | ausgeb* budget*',
  reply: 'reply answer respond write_back | *antwort*',
  // things
  bike: 'bike bicycle ebike cycle | rad rads *rader* *fahrrad* *fahrrader*',
  label: 'label sticker | *etikett* aufkleb* anhanger*',
  print: 'print printer printout | *druck*',
  size: 'size small tiny format dimension large stamp | *grosse* klein* winzig* format* briefmarke*',
  ready: 'ready finished done_with pick_up picked_up pickup collect collection | fertig* *abhol* *abgeholt*',
  workorder: 'work_order job_sheet job_card | auftrag* werkstattauftrag* arbeitsauftrag*',
  parts: 'waiting_for_parts | warten_auf_teile',
  photo: 'photo picture image video photograph pic snapshot | *foto* *bild* video*',
  scan: 'scan qr | scann* qr',
  // web
  website: 'website homepage webpage web_page our_site my_site own_site web_site | *webseit* *website* *homepage* *internetseit*',
  embed: 'embed insert integrate widget put_on_our put_on_my put_it_on built_into html button | einbau* *einbind* einbett* einfug* *knopf*',
  blank: 'blank white empty nothing_there white_box empty_space empty_box | leer* weiss weisse* weisser*',
  language: 'language dutch english german french spanish danish translate translation | *sprache* *sprachig* deutsch* englisch* franzosisch* niederlandisch* danisch* spanisch* ubersetz*',
  address: 'address url domain | *adress* anschrift* umgezogen',
  link: 'link | *link*',
  wronghands: 'wrong_hands wrong_person ex_employee former_employee shouldnt_have_it | falsche_hande falschen_person ehemalig*',
  sync: 'up_to_date refresh hours_behind hours_late too_late delay out_of_date not_updated sync synchronise synchronize | *aktualisier* verzoger* *synchron* veraltet*',
  // data
  import: 'import upload take_over taken_over bring_over migrate get_them_into get_into_spokeday load_in | *import* *einspiel* ubernehm* ubernomm* hochlad* einles*',
  spreadsheet: 'spreadsheet excel csv file list sheet | *excel* *tabelle* csv *datei* *liste*',
  undo: 'undo revert take_back get_rid_of reverse wrong_file wrong_list by_mistake pull_it_back pull_that_back call_it_back call_back called_back recall unsend | ruckgangig* versehentlich* falsche_datei falsche_liste',
  export: 'export download backup copy_of_everything copy_of_our get_everything_out take_with data_out | *export* *herunterlad* *download* sicherung* mitnehm*',
  delete: 'delete remove erase wipe get_rid_of take_out | *losch* entfern*',
  data: 'data stuff records personal_information everything | *daten* alles',
  letters: 'umlaut character letter garbled gibberish question_marks special_characters | umlaut* sonderzeichen* buchstab*',
  history: 'history past_repairs old_repairs past_jobs | historie* fruhere_reparatur* alte_reparatur*',
  // places
  location: 'location branch second_shop second_store other_shop another_shop two_shops three_shops four_shops both_shops second_workshop third_shop new_shop shops stores | *filial* *standort* zweite_werkstatt zweiten_werkstatt zweiten_laden zweiter_laden niederlassung* laden',
  turnover: 'turnover revenue earnings sales_figures how_much_we_make takings report | *umsatz* einnahm* *bericht* auswertung*',
  // trouble
  outage: 'outage down offline not_reachable unreachable status whole_site server | *storung* ausfall* offline server* nicht_erreichbar lahm*',
  lost: 'lost lose stolen missing broke broken fell_into new_phone | verlor* verlier* ist_weg gestohlen geklaut kaputt* neues_handy',
  phone: 'phone mobile cell cellphone smartphone iphone android | *handy* *telefon* smartphone* iphone mobil*',
  expired: 'expire expired no_longer_works not_valid | *abgelauf* ungultig*',
  walkthrough: 'walk_us walk_through training show_us introduction get_started book_a_call explain_it video_call | *einfuhrung* *schulung* einweis* zeigen',
  weekend: 'weekend saturday sunday | *wochenend* samstag* sonntag*',
  // what customers of other helpdesks ask about
  order: 'order purchase | *bestell*',
  delivery: 'delivery shipping parcel shipment courier | *liefer* *versand* paket*',
  returngoods: 'return_label return_the_order | *rucksend* *retour*',
  warranty: 'warranty guarantee | *garantie* gewahrleist*',
};

/** What people wish for. Where no article has it, the answer is not in the articles, whatever else fits. */
const WISHES: Record<string, string> = {
  discount: 'discount lower_price reduced_price special_price coupon promo rebate cheaper_for charity nonprofit student | *rabatt* ermassig* nachlass* gunstiger_fur gemeinnutzig* verein*',
  banktransfer: 'bank_transfer wire_transfer direct_debit by_transfer paypal standing_order | uberweisung* lastschrift* paypal dauerauftrag*',
  stock: 'stock inventory spare_parts warehouse parts_list | *lager* ersatzteil* bestand*',
  till: 'till cash_register pos checkout sell_bikes sell_things | *kasse* kassenbon*',
  paymentdetails: 'payment_details payment_method bank_details new_card my_card_expires change_my_card change_the_card changing_my_card | bankverbindung* zahlungsdaten* zahlungsmittel* zahlungsart* neue_karte',
  voucher: 'voucher gift_card gift_cards | *gutschein*',
  newsletter: 'newsletter marketing campaign mailing bulk | *newsletter* werbung* rundmail*',
  api: 'api webhook zapier integration integrate_with connect_to connect_with interface | *schnittstelle* api anbind* anschliess* verbinden_mit',
  nativeapp: 'have_an_app is_there_an_app your_app app_for native_app mobile_app app_store play_store tablet ipad android_app | *tablet* ipad app_store als_app richtige_app',
  darkmode: 'dark_mode | dunkelmodus* dark_mode',
  design: 'colour color logo font theme design branding | *farbe* *logo* schrift* *design*',
  review: 'review rating google_reviews stars | *bewert* rezension*',
  whatsapp: 'whatsapp telegram signal messenger | whatsapp telegram',
  fax: 'fax | fax*',
  timesheet: 'working_hours clock_in clock_out time_tracking payroll timesheet overtime wages | *arbeitszeit* *stempel* *lohn* zeiterfass* uberstund*',
  rental: 'rent rental hire_out lend loan_bike | *verleih* *vermiet* *leihrad* mietrad*',
  job: 'job_application vacancy vacancies apply internship work_for_you | *bewerb* praktik* stellenangebot*',
  recurring: 'recurring every_week repeat_booking standing_appointment waiting_list waitlist | *wiederkehrend* wartelist* serientermin* jede_woche',
  insurance: 'leasing jobrad | *leasing* jobrad*',
  signature: 'sign_off signature sign_the | *unterschr* signatur*',
  quote: 'quote estimate quotation | kostenvoranschlag* angebot*',
};

/** Said in nearly every mail: it counts, but less. */
const COMMON: Record<string, string> = {
  add: 'add attach create set_up enter register put_in fill_in new | hinzufug* *anleg* eintrag* eingeb* neu neue neuer neuen neues leg lege eroffn* machen_auf mache_auf',
  change: 'change edit adjust modify different switch correct | *ander* wechsel* anpass* umstell* korrigier*',
  see: 'see show view find | seh* zeig* find* anzeig*',
  choose: 'choose pick decide set | *wahl* einstell* bestimm*',
  time: 'minute hour week morning day today last_month this_month next_month last_year | letzten_monat diesen_monat nachsten_monat minute* stunde* woche* wochen tag tage morgens',
  open: 'open | offnen offne',
  page: 'page site screen | seite*',
  account: 'account profile | *konto* account*',
  turn: 'stop end | stopp*',
  atonce: 'at_once right_away straight_away immediately take_effect this_minute | sofort gleich umgehend',
  send: 'go_out goes_out going_out went_out send sent | rausgeh* geht_raus geht_die versend* verschick*',
  keep: 'keep store retain hang_on_to | aufbewahr* behalt* speicher*',
  check: 'check verify | pruf* gepruft*',
  number: 'number | nummer*',
};

const STOP_ENGLISH = `a about above across actually after afterwards again against ago all almost along also although always am among an and any anybody anyone anything anyway anywhere are arent around as ask asked asking at back be because been before
  behind being believe below best better between big bit both bring but buy by came can cannot cant care case cause certain certainly clear clearly come comes coming could couldnt cup dear depend did didnt do does doesnt doing done dont down each either else enough especially etc even
  ever every everybody everyone everywhere exact exactly explain fact fairly far fast feel few figure fine first for forward found further additional another from fully gave general generally get gets getting give given gives go goes going gone gonna good got gotten great guess had half happen happened
  happening happens happy hard hardly has hasnt have havent having he hear heard hello help her here hers hey hi him himself his hope hoping how however i id if ill im imagine in inside instead into is isnt it its itself ive just keep keeps kept kind kindly knew know known knows last lately later least
  less let lets like likely little live long look looked looking looks lot lots love luck made main make makes making man many matter may maybe me mean means meant meantime meet mention might mind mine moment more most mostly mr mrs ms much must my myself name near nearly necessary need needed needs neither never nevertheless
  next nice no nobody none nor normal normally not note nothing notice now nowhere obviously of off often oh ok okay old on once one ones only onto or other others otherwise ought our ours out over part people per perhaps person place plain please point possible possibly prefer pretty probably problem problems properly put
   question questions quick quickly quite rather read really reason recently regard regarding regards right run running said same saw say saying says seem seems seen self sense seriously several shall she short should shouldnt side simple simply since situation so some somebody somehow someone something sometime sometimes somewhere soon sorry sort spokeday still such suddenly suppose sure
   take taken takes taking talk tell than thank thanks that thats the their them themselves then there theres these they theyre thing things think this those though thought three through thru thus till to together told tomorrow tonight too took toward towards tried tries trouble true try trying two type under understand unfortunately unless unlike until up upon us usual usually use used uses using very via w
  wait waiting want wanted wants was wasnt way ways we well went were werent weve what whatever whats when whenever where wherever whether which while who whole whom whose why will wish with within without wonder wondering wont word words work worked working works world would wouldnt write wrong wrote yeah yes yesterday yet you youd youll your youre yours yourself youve z
  workshop shop business company kind cheers best sincerely team hi morning afternoon evening january february march april may june july august september october november december monday tuesday wednesday thursday friday four five six seven eight nine ten able start started send sent sending gets guys program software system tool app spokedays via btw asap pls plz`;

const STOP_GERMAN = `ab aber abend all alle allem allen aller allerdings alles als also am an andere anderen anders auch auf aus ausserdem bei beide beiden beim bekomme bekommen bekommt benotige benotigen besser besten bestens bin bis bisher bitte bleiben bleibt brauche brauchen braucht bringen da dabei dadurch dafur dagegen daher damit danach dank danke dann daran darauf darf darum das dass davon dazu dein dem den denn der des
  deshalb dessen die dies diese diesem diesen dieser dieses direkt doch dort drei du durch durfen eben eigene eigenen eigener eigentlich ein eine einem einen einer eines einfach einige einmal er erst ersten es etwas euch euer eure eurem euren eurer fast falls frage fragen freue freundliche freundlichen fur ganz ganze ganzen gar geben gebt geehrte geehrter geehrten gehen geht gemacht genau gerade gern gerne gestern gibt gleich gross gruss grusse gut gute guten hab habe haben habt halb hallo hat
  hatte hatten hatte heisst helfen herr heute hier hilfe hoffe ich ihm ihn ihnen ihr ihre ihrem ihren ihrer im immer in ins ist ja je jede jeden jeder jedes jemand jemanden jetzt kam kann kannst kein keine keinem keinen keiner klappt klar kommen kommt konnen konnt konnte konnten konnten kriege kriegen kurz lassen lasst leider letzte letzten letzter lieb liebe lieben liegt mache machen macht mal man manche manchmal mehr
  mein meine meinem meinen meiner meines meldet mfg mich mir mit mochte mochten moglich moglichkeit moin morgen muss mussen musste nach nachste nachsten nachster nacht namlich naturlich nehmen nicht nichts nie niemand noch nochmal normal nun nur ob oben oder oft ohne paar per problem richtig sage sagen sagt schnell schon schone schonen schreibe schreiben sehr sei seid sein seine seinem seinen seiner seit selbst
  sich sicher sie sind so sofort sogar solche soll sollen sollte sollten somit sondern sonst stehen steht stelle stimmt tun tut uber uberhaupt ubrigens um und uns unser unsere unserem unseren unserer unten unter viel viele vielen vielleicht vier vom von vor vorher wahrend war waren warum was weg wegen weil weiss weiter weitere weiterer weiteren welche welchem welchen welcher welches wenn wer werde werden wie wieder will willst wir wird wo wohl wollen wollte wollten worden wurde wurden
  zu zum zur zuruck zusammen zwar zwei zwischen werkstatt werkstatten laden januar februar marz april mai juni juli august september oktober november dezember montag dienstag mittwoch donnerstag freitag spokeday programm software system firma betrieb tag tage viele grusse lg vg hi team besteht geworden irgendwie irgendwo`;

const list = (text: string): Set<string> => new Set(words(text));
const STOP: Record<string, Set<string>> = {
  en: list(STOP_ENGLISH),
  de: list(STOP_GERMAN),
  fr: list('bonjour je nous vous est les des une pour dans avec pas merci mon notre votre comment quand cette sont que qui sur mais'),
  es: list('hola gracias para con una los las por que como cuando mi nuestro nuestra podemos puedo quiero esta este pero del cada y el'),
  nl: list('hallo ik wij jullie een het niet mijn onze voor met kan kunnen hoe wanneer graag bedankt van naar ook maar heb hebben deze dat'),
  da: list('hej jeg vi ikke et til med hvordan kan vores og det for tak hvad af som'),
};

const IRREGULAR: Record<string, string> = {
  paid: 'pay', lost: 'lose', sent: 'send', bought: 'buy', forgot: 'forget', forgotten: 'forget', sold: 'sell', came: 'come', left: 'leave', broke: 'break', broken: 'break', chosen: 'choose', went: 'go', children: 'child',
};

/** They only look like a form of another word. */
const WHOLE = new Set(['accounting', 'takings', 'evening', 'morning', 'theme', 'building', 'during']);

export function stem(word: string): string {
  if (WHOLE.has(word)) return word;
  let w = IRREGULAR[word] ?? word;
  if (w.length > 4 && w.endsWith('ies')) w = `${w.slice(0, -3)}y`;
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
  if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
  if (w.length > 4 && /([^aeiouls])\1$/.test(w)) w = w.slice(0, -1);
  return w.length > 3 && w.endsWith('e') && !w.endsWith('ee') ? w.slice(0, -1) : w;
}

// ---- looking words up ----

interface Name {
  thing: string;
  /** One test for each word of it. */
  parts: Array<(word: string, root: string) => boolean>;
}

/** By language, and by how many words a name has: the longer one is meant when both fit. */
const NAMES: Record<'en' | 'de', Name[]> = { en: [], de: [] };
const byWord = new Map<string, Name[]>();

const germanPart = (pattern: string) => {
  const whole = new RegExp(`^${pattern.replace(/\*/g, '.*')}$`);
  return (word: string) => whole.test(word);
};

for (const [thing, names] of [...Object.entries(THINGS), ...Object.entries(WISHES), ...Object.entries(COMMON)]) {
  const [english, german = ''] = names.split('|').map((part) => part.trim().split(/\s+/).filter(Boolean));
  for (const name of english) {
    const roots = name.split('_').map(stem);
    NAMES.en.push({ thing, parts: roots.map((r) => (_, root) => root === r) });
  }
  for (const name of german) NAMES.de.push({ thing, parts: name.split('_').map(germanPart) });
}

function beginningWith(word: string, language: 'en' | 'de'): Name[] {
  const key = `${language} ${word}`;
  let found = byWord.get(key);
  if (!found) {
    const root = stem(word);
    found = [...NAMES.en, ...(language === 'de' ? NAMES.de : [])].filter((n) => n.parts[0](word, root));
    if (byWord.size > 50_000) byWord.clear();
    byWord.set(key, found);
  }
  return found;
}

/** One thing that is spoken of. */
export interface Mention {
  /** As it stands in the text. */
  said: string;
  /** The things it can mean. Empty for a word that no list here has. */
  things: string[];
  root: string;
  /** Said in nearly every mail. */
  common: boolean;
  /** Something an article would have to name. */
  wish: boolean;
  /** A day of the year. It tells something only where an article names the same one. */
  day?: boolean;
}

const MONTHS = ['jan(?:uary|uar)?', 'feb(?:ruary|ruar)?', 'mar(?:ch)?|marz|maerz', 'apr(?:il)?', 'may|mai', 'june?|juni', 'july?|juli', 'aug(?:ust)?', 'sept?(?:ember)?', 'o[ck]t(?:ober)?', 'nov(?:ember)?', 'de[cz](?:ember)?'];
const MONTH = `(?:${MONTHS.join('|')})`;
/** "am 6. Januar": that point ends no sentence. To be put behind the space after it. */
export const NOT_IN_A_DATE = '(?<!\\b\\d{1,2}\\.\\s+(?=(?:[Jj]an|[Ff]eb|[Mm](?:\u00e4|ae)r|[Aa]pr|[Mm]ai|[Jj]u[nl]|[Aa]ug|[Ss]ep|[Oo]kt|[Nn]ov|[Dd]ez)))';
const DAY = '(?:0?[1-9]|[12]\\d|3[01])(?:st|nd|rd|th|\\.)?';
const BETWEEN = '\\s*(?:,|and|or|und|oder|&|to|until|till|bis|-|\u2013)\\s*';
/** "1 and 6 January", "6. Januar", "January 6th", "6.1.", "2027-01-06". A number with a slash can be read in two ways, so it is left alone. */
const DATES = new RegExp([
  `\\b(${DAY}(?:${BETWEEN}${DAY})*)\\s*(?:of\\s+)?(${MONTH})\\b`, `\\b(${MONTH})\\.?\\s+(?:the\\s+)?(${DAY}(?:${BETWEEN}${DAY})*)(?![\\d:])`,
  '\\b(\\d{1,2})\\.\\s?(\\d{1,2})\\.(?:\\d{2,4})?(?!\\d)', '\\b\\d{4}-(\\d{2})-(\\d{2})\\b',
].join('|'), 'g');

/** Days of the year that are named, each as `day 1-6`, and the text without them. */
function daysIn(text: string): { days: Mention[]; rest: string } {
  const clean = text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const days: Mention[] = [];
  // A bare number stands in their place: it is no word, and keeps its neighbours apart.
  const rest = clean.replace(DATES, (said: string, before?: string, name?: string, name2?: string, after?: string, day?: string, month?: string, isoMonth?: string, isoDay?: string) => {
    const named = name ?? name2;
    const inMonth = named ? MONTHS.findIndex((m) => new RegExp(`^(?:${m})$`).test(named)) + 1 : Number(month ?? isoMonth);
    const list = (before ?? after ?? day ?? isoDay)!;
    const [first, last, ...more] = [...list.matchAll(/\d+/g)].map((d) => Number(d[0]));
    const all = last > first && !more.length && /to|til|bis|-|\u2013/.test(list) ? Array.from({ length: last - first + 1 }, (_, i) => first + i) : [first, last, ...more];
    for (const d of all) if (d >= 1 && d <= 31 && inMonth >= 1 && inMonth <= 12) days.push({ said: said.trim(), things: [`day ${inMonth}-${d}`], root: '', common: false, wish: false, day: true });
    return ' 0 ';
  });
  return { days, rest: days.length ? rest : text };
}

const speaks = (language: string): 'en' | 'de' => (language === 'de' ? 'de' : 'en');

export function mentionsIn(text: string, language: string): Mention[] {
  const { days, rest } = daysIn(text);
  const all = words(rest);
  const lang = speaks(language);
  const out: Mention[] = [];
  for (let i = 0; i < all.length; i++) {
    const fits = beginningWith(all[i], lang).filter((n) => n.parts.every((part, k) => i + k < all.length && part(all[i + k], stem(all[i + k]))));
    const length = Math.max(0, ...fits.map((n) => n.parts.length));
    const things = [...new Set(fits.filter((n) => n.parts.length === length).map((n) => n.thing))];
    if (things.length) {
      out.push({ said: all.slice(i, i + length).join(' '), things, root: length === 1 ? stem(all[i]) : '', common: things.every((t) => t in COMMON), wish: things.every((t) => t in WISHES) });
      i += length - 1;
    } else if (all[i].length > 1 && !/^\d+$/.test(all[i]) && !STOP.en.has(all[i]) && !(lang === 'de' && STOP.de.has(all[i]))) {
      out.push({ said: all[i], things: [], root: stem(all[i]), common: false, wish: false });
    }
  }
  return [...out, ...days];
}

/** Languages that share words count against each other, so only a clear lead decides. */
export function languageOf(text: string): string {
  const seen = words(text);
  const score = Object.entries(STOP).map(([name, stop]) => ({ name, n: seen.filter((w) => stop.has(w)).length }));
  score.sort((a, b) => b.n - a.n);
  if (score[0].n) return score[0].name;
  return seen.some((w) => NAMES.de.some((n) => n.parts.length === 1 && n.parts[0](w, w))) ? 'de' : 'en';
}
