export { readMailboxConfig } from "./config";
export {
  listFolders,
  listLetters,
  moveLetter,
  readAttachment,
  readLetter,
  replyLetter,
  sendLetter,
} from "./store";
export type { MailLetter } from "./store";
export type { MailAttachment, MailFolder, MailSummary } from "./letters";
