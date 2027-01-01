/** For the people at the desk: what to press, in the words that stand on the screen. Nothing here needs a technician. */
export interface Chapter { id: string; title: string; about: string; steps: string[]; also?: string }

export const GUIDE: Chapter[] = [
  {
    id: "answer", title: "Answer a ticket",
    about: "Every message of a customer is a ticket, with everything that was said on it.",
    steps: [
      "Open Inbox. Needs a reply shows who waits for you, the most urgent first.",
      "Choose a ticket, press Reply, write, and press Send. For five seconds you can still press Undo.",
      "Note is for your team alone. Write @ and a name, and that person hears of it.",
      "The button with the status says how it goes on: Waiting for customer, On hold or Solved. When the customer writes again, the ticket is open again.",
    ],
    also: "Everything can be done with the keyboard. Press ? in the inbox to see the keys.",
  },
  {
    id: "approve", title: "Approve what an agent wrote",
    about: "An agent is a program that reads tickets and writes answers, like Claude. As long as you do not say otherwise, nothing it writes goes out before a person has read it.",
    steps: [
      "Inbox, For approval shows the drafts that wait.",
      "Beside each draft stands why it answers so, which article it rests on, and what it is not sure of.",
      "Press Approve and send, or Edit to change it first, or Reject and say why. The agent reads your reason.",
      "Under Automation, Agents you write your house rules: the tone, what may be promised, when a person has to decide. There you can also let agents send by themselves when they are sure.",
    ],
    also: "No drafts come? Somebody has to connect an agent first. Show them “Command line and agents” above.",
  },
  {
    id: "mail", title: "Connect your mailbox",
    about: "Then every mail to your support address is a ticket, and your answers go out from that address. An admin does this under Settings, E-mail.",
    steps: [
      "Type the address of your mailbox and its password. Some providers want a password made for programs: the page says where you get it.",
      "Choose which mails become tickets: new ones from now on, or also the unanswered ones of the last days.",
      "Reading and sending are both tried before anything is kept. Your mailbox stays as it is: nothing is deleted or moved.",
      "Disconnected for a while? Connect the same address again, and it goes on with the mails that came in between. The page also says which of your answers never left.",
      "On the same page you can write a signature, and a short mail that confirms every new ticket.",
    ],
    also: "Newsletters and automatic mails are left out. The page lists them, and you can turn one into a ticket after all.",
  },
  {
    id: "invite", title: "Invite your team",
    about: "An admin does this under Settings, Team.",
    steps: [
      "Press Invite somebody, give the name and the address, and choose what the person may do.",
      "You get a link. Send it however you like. The person chooses a password and is in. The link opens once, within two weeks.",
      "A Viewer only reads. A Teammate answers tickets and writes articles. An Admin also changes the team, the rules and the settings.",
      "Somebody forgot the password? Press New sign-in link and send them that. For an owner only another owner can do it, so make a second one.",
      "Shut out takes somebody out at once. Their answers stay, and you can let them in again.",
    ],
  },
  {
    id: "articles", title: "Write articles",
    about: "Customers read them, and agents answer from them. Begin with the question you answer most often.",
    steps: [
      "Open Articles and press New article.",
      "Write the question as the title and the answer below it, the way you would tell a customer.",
      "Choose who reads it: customers too, only the team and its agents, or nobody yet.",
    ],
    also: "An article shows which answers rested on it. So you see which ones are worth keeping up to date.",
  },
  {
    id: "rules", title: "Leave the routine to rules",
    about: "A rule does something by itself when a ticket comes in or changes. An admin makes them under Automation.",
    steps: [
      "Press New rule.",
      "Say when: for example a ticket comes in and its text contains “refund”.",
      "Say what then: give it a tag, a priority, or to somebody.",
      "Before you save, you see which of your tickets the rule would have caught.",
    ],
    also: "What a rule did stands in the history of the ticket. Under Settings, Reply times you say when a ticket counts as late.",
  },
  {
    id: "portal", title: "Give your customers a page",
    about: "On the customer portal people read your articles, write to you and follow their tickets. They need no account.",
    steps: [
      "Settings, Customer portal shows its address. Copy it into your mails, or put the line for your website where the link should be.",
      "Whoever writes there gets a private link. Behind it they see your answer, write back and say how you did.",
      "The name on top is your company’s. Change it under Settings, Company.",
    ],
  },
  {
    id: "import", title: "Bring your old tickets",
    about: "From Zendesk, Freshdesk, Intercom, Help Scout, Gorgias, Front, or a spreadsheet. An admin does this under Settings, Import.",
    steps: [
      "Get the export out of your old program. The page says where to find it.",
      "Drop the file. You see what is in it and what would be left out. Nothing is taken in yet.",
      "Press Import. What came in can be taken out again in one step.",
    ],
  },
];

export const WORDS: Array<[word: string, means: string]> = [
  ["Draft", "An answer an agent wrote. A person decides whether it is sent."],
  ["Tag", "A word on a ticket, like “refund”, to find such tickets again."],
  ["Canned response", "A text you send often, ready to put into an answer."],
  ["Macro", "Several steps in one: put in a text, add a tag, change the status."],
  ["API key", "Lets a program work on your desk, like a password for it. It can do what a teammate can, no more."],
  ["Webhook", "Tells another program when something happens here. A technician sets it up."],
];
