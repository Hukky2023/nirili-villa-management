// Automatic daily schedule generation is permanently disabled.
// Compatibility export for older callers; no database writes or schedule creation.
export async function ensureStandardDailyExcursions(_date:string):Promise<void>{}
