.PHONY: install dev kill install-tesseract

install:
	@bash install.sh

install-tesseract:
	@bash install.sh --tesseract-only

dev:
	@bash dev.sh

kill:
	@bash kill.sh