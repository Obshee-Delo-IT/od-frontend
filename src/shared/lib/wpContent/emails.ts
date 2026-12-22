/** An e-mail address in free text; groups are the user and the domain. */
export const EMAIL = /([A-Za-z0-9._%+-]+)@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})/g;

/** `a@b.ru` becomes `a (at) b.ru`, for plain text that ships as is (meta descriptions, previews). */
export const maskEmails = (text: string): string => text.replace(EMAIL, '$1 (at) $2');
