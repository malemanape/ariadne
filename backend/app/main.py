from fastapi import FastAPI

app = FastAPI(title="Ariadne")


@app.get("/health")
def health():
    return {"status": "ok"}
