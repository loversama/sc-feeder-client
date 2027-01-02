/** The installed VOIDLOG, or the earlier test app, in `tasklist /FO CSV /NH`: both type /showlocation too. */
export const OTHER_APP = 'your other VOIDLOG is running';

export const otherTypist = (tasklist: string): string | null => (/^"VOIDLOG\.GG( Test( 05[0-3])?)?\.exe"/im.test(tasklist) ? OTHER_APP : null);
