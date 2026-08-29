from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
import os
import sys

# اضافه کردن پوشه backend به مسیر
sys.path.insert(0, os.path.join(os.path.dirname(__file__), 'backend'))

# ========== FastAPI App ==========
app = FastAPI()

# ========== تنظیمات CORS ==========
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5500",
        "http://127.0.0.1:5500",
        "http://localhost:10000",
        "http://127.0.0.1:10000",
        "http://localhost:8000",
        "http://127.0.0.1:8000",
<<<<<<< HEAD
=======
        "*"  # برای توسعه محلی
>>>>>>> 9295ed27acb96cb21496743a8005d6fee965d490
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ========== ایمپورت کردن مسیرهای بک‌اند ==========
try:
    from backend.main import app as fastapi_app
    for route in fastapi_app.routes:
        app.routes.append(route)
    print("✅ Backend routes loaded")
except Exception as e:
    print(f"❌ Error loading backend: {e}")

# ========== سرو فایل‌های استاتیک (فرانت‌اند) ==========
<<<<<<< HEAD
# سرو فایل‌های استاتیک از پوشه assets
app.mount("/assets", StaticFiles(directory="assets"), name="assets")
=======
app.mount("/static", StaticFiles(directory="."), name="static")
>>>>>>> 9295ed27acb96cb21496743a8005d6fee965d490

@app.get("/")
async def index():
    return FileResponse("index.html")

@app.get("/{path:path}")
async def serve_static(path: str):
    file_path = path
    if os.path.exists(file_path):
        return FileResponse(file_path)
    return {"error": "File not found"}, 404

# ========== اجرا ==========
if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("PORT", 10000)))