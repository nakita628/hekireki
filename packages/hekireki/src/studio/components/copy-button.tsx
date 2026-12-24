import { CopyButton } from 'er-studio-react'

/** The copy button of a text er-studio-react's parts show; `what` names the text to a screen reader. */
export function copyButton(text: string, what: string) {
  return <CopyButton text={text} what={what} />
}
