export function fieldAria(id: string, message?: string) {
  return { "aria-invalid": Boolean(message), "aria-describedby": message ? id : undefined };
}

export function FieldMessage({ id, message }: { id: string; message?: string }) {
  return message ? <small id={id} role="alert" className="trip-field-error">{message}</small> : null;
}
