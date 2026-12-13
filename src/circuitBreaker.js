
export class CircuitBreaker {
    constructor() {
        this.state = "CLOSED";
        this.failures = 0;
        this.failureThreshold = 3;
        this.cooldown = 10000;
        this.openedAt = 0;
        this.trialInProgress = false;
    }

    canRequest() {
        if (this.state === "OPEN") {
            const elapsed = Date.now() - this.openedAt;

            if (elapsed < this.cooldown) {
                return false;
            }

            this.state = "HALF-OPEN";
        }

        if (this.state === "HALF-OPEN") {
            if (this.trialInProgress) {
                return false;
            }

            this.trialInProgress = true;
        }

        return true;
    }

    recordSuccess() {
        this.failures = 0;
        this.state = "CLOSED";
        this.trialInProgress = false;
    }

    recordFailure() {
        this.failures++;

        if (
            this.state === "HALF-OPEN" ||
            this.failures >= this.failureThreshold
        ) {
            this.state = "OPEN";
            this.openedAt = Date.now();
        }

        this.trialInProgress = false;
    }

    getStatus() {
        return {
            state: this.state,
            failures: this.failures,
            failureThreshold: this.failureThreshold,
            cooldown: this.cooldown,
            retryAfterMs: this.state === "OPEN"
                ? Math.max(
                    0,
                    this.cooldown -
                    (Date.now() - this.openedAt)
                )
                : 0
        };
    }
}
