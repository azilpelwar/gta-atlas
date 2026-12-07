import { z } from 'zod';

/** A place id is "<source>:<source's own id>" (pipeline D-102); source ids are letters, digits, spaces and . _ : - */
export const PLACE_ID_RE = /^[a-z][a-z0-9_]{1,40}:[A-Za-z0-9 ._:-]{1,120}$/;

export const placeParams = z.object({ id: z.string().max(170).regex(PLACE_ID_RE, 'Not a valid place id') });
