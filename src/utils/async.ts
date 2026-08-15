export async function mapWithConcurrency<T, R>(
    items: T[],
    concurrency: number,
    mapper: (item: T) => Promise<R>,
): Promise<R[]> {
    const results: R[] = new Array(items.length);

    let nextIndex = 0;

    async function worker(): Promise<void> {
        while (true) {
            const currentIndex = nextIndex++;

            if (currentIndex >= items.length) {
                return;
            }

            results[currentIndex] = await mapper(
                items[currentIndex],
            );
        }
    }

    const workers = Array.from(
        {
            length: Math.min(concurrency, items.length),
        },
        () => worker(),
    );

    await Promise.all(workers);

    return results;
}