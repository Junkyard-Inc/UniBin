import Button from "../../../components/Button/Button";
import Dialog from "../../../components/Dialog/Dialog";
import { UI_TEXT } from "../../../utils/uiText";

// style
import "./RequiredAuthDialog.css";

interface RequiredAuthDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onLoginClick: () => void;
}

export function RequiredAuthDialog(props: RequiredAuthDialogProps) {
  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={UI_TEXT.authPrompt.title}
      description={UI_TEXT.authPrompt.description}
      showCloseButton={false}
      footer={
        <>
          <Button
            className="auth-close"
            variant="ghost"
            onClick={() => props.onOpenChange(false)}
          >
            {UI_TEXT.authPrompt.cancelCta}
          </Button>
          <Button
            className="auth-login"
            variant="primary"
            onClick={props.onLoginClick}
          >
            {UI_TEXT.authPrompt.loginCta}
          </Button>
        </>
      }
    />
  );
}

export default RequiredAuthDialog;
