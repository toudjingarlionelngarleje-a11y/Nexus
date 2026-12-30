import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { asLocale, localeCookie } from '../catalog';
export const getLocale = cache(async () => asLocale((await cookies()).get(localeCookie)?.value));
