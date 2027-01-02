import { useCommandHistory } from '../../pages/workspace/model/commandHistory'
import { useUnsavedForms } from '../../pages/workspace/model/unsavedForms'

/** What one person typed or did and the screens keep outside the query cache goes with their sign-in. */
export function forgetSessionWork() {
  useUnsavedForms.setState({ forms: {} })
  useCommandHistory.getState().clear()
}
