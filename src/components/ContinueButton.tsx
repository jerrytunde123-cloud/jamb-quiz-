"use client";

interface ContinueButtonProps {
  disabled: boolean;
  onClick: () => void;
  label?: string;
  /**
   * Hidden link layered over the button. It is only active once the button is
   * unlocked, and the click is routed through `onClick` so the gate can decide
   * whether to open the link first and unlock on return.
   */
  secretHref?: string;
}

/**
 * Continue button with lock/unlock icon based on disabled state.
 */
export function ContinueButton({
  disabled,
  onClick,
  label = "Continue to Quiz",
  secretHref,
}: ContinueButtonProps) {
  return (
    <div className="continue-wrap">
      <button
        className="continue-btn"
        id="continueBtn"
        disabled={disabled}
        onClick={onClick}
        aria-label={disabled ? "Join both channels to continue" : label}
      >
        <i
          className={`fas ${disabled ? "fa-lock" : "fa-unlock"}`}
          style={{ marginRight: 6 }}
          aria-hidden="true"
        />
        {label}
      </button>

      {/* Invisible link: visitors never see it, but tapping the unlocked
          button opens the Telegram channel before the quiz is released. */}
      {!disabled && secretHref ? (
        <a
          className="continue-secret-link"
          href={secretHref}
          target="_blank"
          rel="noopener noreferrer"
          aria-hidden="true"
          tabIndex={-1}
          onClick={(e) => {
            e.preventDefault();
            onClick();
          }}
        />
      ) : null}
    </div>
  );
}
