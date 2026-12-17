import { Toast, Toaster, createToaster } from "@ark-ui/react";
import { X } from "lucide-react";
import "./PopupToaster.css";

export const toaster = createToaster({
  placement: "bottom-end",
  gap: 12,
});

export function PopupToaster() {
  return (
    <Toaster toaster={toaster}>
      {(toast) => (
        <Toast.Root key={toast.id} className={`popup popup--${toast.type}`}>
          <div className="popup-body">
            {toast.title && (
              <Toast.Title className="popup-title">{toast.title}</Toast.Title>
            )}
            {toast.description && (
              <Toast.Description className="popup-description">
                {toast.description}
              </Toast.Description>
            )}
          </div>
          <Toast.CloseTrigger className="popup-close" aria-label="Chiudi">
            <X size={16} />
          </Toast.CloseTrigger>
        </Toast.Root>
      )}
    </Toaster>
  );
}
