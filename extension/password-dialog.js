/** Password dialog for an encrypted PDF. */
export class PasswordDialog {
  #controls;

  constructor(controls) {
    this.#controls = controls;
  }

  /** The password, or null if the user declined to enter it. */
  ask(message) {
    const { dialog, prompt, input } = this.#controls;
    prompt.textContent = message;
    input.value = "";
    dialog.returnValue = "";
    dialog.showModal();
    return new Promise((resolve) => {
      dialog.addEventListener("close", () => {
        resolve(dialog.returnValue === "open" ? input.value : null);
      }, { once: true });
    });
  }
}
