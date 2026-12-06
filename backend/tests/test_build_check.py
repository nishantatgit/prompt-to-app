from agents.build_check import python_errors


def test_no_api_folder_means_no_errors(tmp_path):
    assert python_errors(tmp_path) == ""


def test_valid_python_passes(tmp_path):
    (tmp_path / "api").mkdir()
    (tmp_path / "api" / "index.py").write_text("from fastapi import FastAPI\napp = FastAPI()\n")
    assert python_errors(tmp_path) == ""


def test_syntax_error_is_reported_with_file_and_line(tmp_path):
    (tmp_path / "api").mkdir()
    (tmp_path / "api" / "index.py").write_text("def broken(:\n    pass\n")
    errors = python_errors(tmp_path)
    assert "api/index.py:1" in errors


def test_compiling_writes_no_cache_files(tmp_path):
    (tmp_path / "api").mkdir()
    (tmp_path / "api" / "index.py").write_text("x = 1\n")
    python_errors(tmp_path)
    assert not (tmp_path / "api" / "__pycache__").exists()


def _api_file(tmp_path, content):
    (tmp_path / "api").mkdir()
    path = tmp_path / "api" / "index.py"
    if isinstance(content, bytes):
        path.write_bytes(content)
    else:
        path.write_text(content, encoding="utf-8")
    return path


def test_python_314_only_syntax_is_reported(tmp_path):
    # Vercel runs api/ on Python 3.12, where this is a syntax error.
    _api_file(tmp_path, "try:\n    pass\nexcept ValueError, TypeError:\n    pass\n")
    errors = python_errors(tmp_path)
    assert "api/index.py:" in errors and "only supported in Python 3.14" in errors


def test_t_strings_are_reported(tmp_path):
    _api_file(tmp_path, 'name = "x"\ngreeting = t"hi {name}"\n')
    assert "api/index.py:2" in python_errors(tmp_path)


def test_python_312_syntax_passes(tmp_path):
    _api_file(
        tmp_path,
        "type Id = int\n\n"
        "def first[T](xs: list[T]) -> T:\n    return xs[0]\n\n"
        'msg = f"{"nested"}"\n',
    )
    assert python_errors(tmp_path) == ""


def test_compiler_errors_are_still_reported(tmp_path):
    _api_file(tmp_path, "x = 1\nreturn x\n")
    assert "api/index.py:2" in python_errors(tmp_path)


def test_non_ascii_text_is_read_as_utf8(tmp_path):
    _api_file(tmp_path, 'PRICE = "₹ 499"\nGREETING = "नमस्ते"\n')
    assert python_errors(tmp_path) == ""


def test_a_file_that_is_not_utf8_is_reported_not_raised(tmp_path):
    _api_file(tmp_path, b'NAME = "caf\xe9"\n')
    assert "api/index.py" in python_errors(tmp_path)
