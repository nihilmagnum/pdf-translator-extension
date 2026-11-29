/** Диалог пароля зашифрованного PDF. */
export class PasswordDialog {
  #controls;

  constructor(controls) {
    this.#controls = controls;
  }

  /** Пароль или null, если пользователь отказался его вводить. */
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
