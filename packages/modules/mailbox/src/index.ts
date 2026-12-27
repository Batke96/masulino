export { mailboxConfigured, readMailboxConfig, useLocalMailbox } from "./config";
export {
  createFolder,
  deleteLetter,
  listFolders,
  listLetters,
  moveLetter,
  readAttachment,
  readLetter,
  replyLetter,
  sendLetter,
  setLetterSeen,
} from "./store";
export type { MailLetter } from "./store";
export type { MailAttachment, MailFolder, MailSummary } from "./letters";
