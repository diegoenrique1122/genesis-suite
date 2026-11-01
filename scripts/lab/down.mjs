import { dockerOrExit, supabase } from './lib.mjs';

dockerOrExit();
supabase(['stop']);
