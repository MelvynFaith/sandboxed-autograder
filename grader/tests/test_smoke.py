import harness


def test_package_importable():
    assert harness.__version__ == "1.1.0"
